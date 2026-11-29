use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer as sol_transfer, Transfer as SolTransfer};
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer as SplTransfer};

pub mod constants;
pub mod errors;
pub mod events;
pub mod helpers;
pub mod state;

use constants::*;
use errors::ElectrorexError;
use events::*;
use helpers::*;
use state::*;

declare_id!("27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv");

#[program]
pub mod electrorex {
    use super::*;

    /// Initializes the global Electrorex platform config (treasury and fee bps).
    pub fn initialize_platform(ctx: Context<InitializePlatform>, fee_bps: u16) -> Result<()> {
        require!(fee_bps <= MAX_FEE_BPS, ElectrorexError::FeeTooHigh);
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.treasury = ctx.accounts.treasury.key();
        config.fee_bps = fee_bps;
        config.is_paused = false;
        config.bump = ctx.bumps.config;

        emit!(PlatformInitialized {
            admin: config.admin,
            treasury: config.treasury,
            fee_bps,
        });
        Ok(())
    }

    /// Registers a microcontroller (`P1`) with its unique Solana `device_wallet` and policies.
    pub fn register_device(
        ctx: Context<RegisterDevice>,
        device_id_hash: [u8; 32],
        route: String,
        device_wallet: Pubkey,
        payout_destination: Pubkey,
        max_daily_tx: u32,
    ) -> Result<()> {
        require!(route.len() <= MAX_ROUTE_LEN, ElectrorexError::RouteTooLong);
        let now = Clock::get()?.unix_timestamp;
        let device = &mut ctx.accounts.device;

        device.owner_authority = ctx.accounts.owner_authority.key();
        device.device_wallet = device_wallet;
        device.payout_destination = payout_destination;
        device.device_id_hash = device_id_hash;
        device.route = route.clone();
        device.is_active = true;
        device.max_daily_tx = max_daily_tx;
        device.daily_tx_count = 0;
        device.last_reset_ts = now;
        device.device_nonce = 0;
        device.total_cash_sales = 0;
        device.cash_tx_count = 0;
        device.total_crypto_volume = 0;
        device.bump = ctx.bumps.device;

        emit!(DeviceRegistered {
            device: device.key(),
            owner_authority: device.owner_authority,
            device_wallet,
            payout_destination,
            route,
            max_daily_tx,
        });
        Ok(())
    }

    /// Updates Kill Switch (`is_active`), daily cap, or payout destination (owner only).
    pub fn set_device_policy(
        ctx: Context<SetDevicePolicy>,
        is_active: bool,
        max_daily_tx: u32,
        payout_destination: Pubkey,
    ) -> Result<()> {
        let device = &mut ctx.accounts.device;
        device.is_active = is_active;
        device.max_daily_tx = max_daily_tx;
        device.payout_destination = payout_destination;

        emit!(DevicePolicyUpdated {
            device: device.key(),
            is_active,
            max_daily_tx,
            payout_destination,
        });
        Ok(())
    }

    /// Creates or updates a catalog item/SKU (`"refresco"`, `"vaca-042"`) bound to a device.
    pub fn upsert_item(
        ctx: Context<UpsertItem>,
        sku_hash: [u8; 32],
        sku: String,
        currency_mint: Option<Pubkey>,
        price_amount: u64,
        is_active: bool,
    ) -> Result<()> {
        require!(sku.len() <= MAX_SKU_LEN, ElectrorexError::SkuTooLong);
        let now = Clock::get()?.unix_timestamp;
        let item = &mut ctx.accounts.item;

        if item.device == Pubkey::default() {
            item.device = ctx.accounts.device.key();
            item.sku_hash = sku_hash;
            item.sales_count = 0;
            item.last_state_hash = [0u8; 32];
            item.bump = ctx.bumps.item;
        }
        item.sku = sku.clone();
        item.currency_mint = currency_mint;
        item.price_amount = price_amount;
        item.last_updated_ts = now;
        item.is_active = is_active;

        emit!(ItemUpserted {
            device: item.device,
            item: item.key(),
            sku,
            currency_mint,
            price_amount,
            is_active,
        });
        Ok(())
    }

    /// Signed by the device's unique `device_wallet` (0 SOL) to record a physical cash sale or sensor event.
    pub fn sign_device_event(
        ctx: Context<SignDeviceEvent>,
        kind: u8,
        item_code: String,
        amount: u64,
        payload_hash: [u8; 32],
        nonce: u64,
    ) -> Result<()> {
        require!(!ctx.accounts.config.is_paused, ElectrorexError::PlatformPaused);
        require!(item_code.len() <= MAX_SKU_LEN, ElectrorexError::SkuTooLong);

        let now = Clock::get()?.unix_timestamp;
        let device = &mut ctx.accounts.device;
        validate_and_advance_device(device, now, nonce)?;

        if kind == EVENT_KIND_CASH_SALE {
            device.total_cash_sales = device
                .total_cash_sales
                .checked_add(amount)
                .ok_or(ElectrorexError::ArithmeticOverflow)?;
            device.cash_tx_count = device
                .cash_tx_count
                .checked_add(1)
                .ok_or(ElectrorexError::ArithmeticOverflow)?;
        }

        emit!(DeviceEventSigned {
            device: device.key(),
            device_wallet: device.device_wallet,
            kind,
            item_code,
            amount,
            payload_hash,
            nonce,
            ts: now,
        });
        Ok(())
    }

    /// Pays for a catalog item in native SOL, splitting platform fee and locking net in `sol_vault`.
    pub fn execute_payment_sol(
        ctx: Context<ExecutePaymentSol>,
        order_id: [u8; 16],
        qty: u64,
        expires_ts: i64,
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.is_paused, ElectrorexError::PlatformPaused);
        require!(ctx.accounts.device.is_active, ElectrorexError::DeviceInactive);
        require!(ctx.accounts.item.is_active, ElectrorexError::ItemInactive);
        require!(
            ctx.accounts.item.currency_mint.is_none(),
            ElectrorexError::CurrencyMismatch
        );
        require!(qty > 0, ElectrorexError::InvalidQuantity);

        let amount = ctx
            .accounts
            .item
            .price_amount
            .checked_mul(qty)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;
        require!(amount > 0, ElectrorexError::ZeroAmount);

        let (fee, net) = compute_fee_split(amount, config.fee_bps)?;
        let rent_min = Rent::get()?.minimum_balance(0);
        let projected_vault = ctx
            .accounts
            .sol_vault
            .lamports()
            .checked_add(net)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;
        require!(projected_vault >= rent_min, ElectrorexError::RentViolation);

        if fee > 0 {
            sol_transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    SolTransfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                ),
                fee,
            )?;
        }

        if net > 0 {
            sol_transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    SolTransfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.sol_vault.to_account_info(),
                    },
                ),
                net,
            )?;
        }

        let now = Clock::get()?.unix_timestamp;
        let device = &mut ctx.accounts.device;
        let item = &mut ctx.accounts.item;
        item.sales_count = item
            .sales_count
            .checked_add(qty)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;
        device.total_crypto_volume = device
            .total_crypto_volume
            .checked_add(amount)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;

        let receipt = &mut ctx.accounts.receipt;
        receipt.order_id = order_id;
        receipt.payer = ctx.accounts.buyer.key();
        receipt.device = device.key();
        receipt.sku = item.sku.clone();
        receipt.currency_mint = None;
        receipt.amount_paid = amount;
        receipt.fee_paid = fee;
        receipt.status = RECEIPT_PAID_PENDING_ACK;
        receipt.created_ts = now;
        receipt.expires_ts = expires_ts;
        receipt.bump = ctx.bumps.receipt;

        emit!(PaymentExecuted {
            order_id,
            device: device.key(),
            device_wallet: device.device_wallet,
            payer: receipt.payer,
            sku: item.sku.clone(),
            currency_mint: None,
            qty,
            amount,
            fee,
            ts: now,
        });
        Ok(())
    }

    /// Pays for a catalog item in SPL Token (e.g., Devnet USDC), splitting fee and locking net in `device_vault_ata`.
    pub fn execute_payment_spl(
        ctx: Context<ExecutePaymentSpl>,
        order_id: [u8; 16],
        qty: u64,
        expires_ts: i64,
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.is_paused, ElectrorexError::PlatformPaused);
        require!(ctx.accounts.device.is_active, ElectrorexError::DeviceInactive);
        require!(ctx.accounts.item.is_active, ElectrorexError::ItemInactive);
        require!(
            ctx.accounts.item.currency_mint == Some(ctx.accounts.mint.key()),
            ElectrorexError::CurrencyMismatch
        );
        require!(qty > 0, ElectrorexError::InvalidQuantity);

        let amount = ctx
            .accounts
            .item
            .price_amount
            .checked_mul(qty)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;
        require!(amount > 0, ElectrorexError::ZeroAmount);

        let (fee, net) = compute_fee_split(amount, config.fee_bps)?;

        if fee > 0 {
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    SplTransfer {
                        from: ctx.accounts.buyer_ata.to_account_info(),
                        to: ctx.accounts.treasury_ata.to_account_info(),
                        authority: ctx.accounts.buyer.to_account_info(),
                    },
                ),
                fee,
            )?;
        }

        if net > 0 {
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    SplTransfer {
                        from: ctx.accounts.buyer_ata.to_account_info(),
                        to: ctx.accounts.device_vault_ata.to_account_info(),
                        authority: ctx.accounts.buyer.to_account_info(),
                    },
                ),
                net,
            )?;
        }

        let now = Clock::get()?.unix_timestamp;
        let device = &mut ctx.accounts.device;
        let item = &mut ctx.accounts.item;
        item.sales_count = item
            .sales_count
            .checked_add(qty)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;
        device.total_crypto_volume = device
            .total_crypto_volume
            .checked_add(amount)
            .ok_or(ElectrorexError::ArithmeticOverflow)?;

        let receipt = &mut ctx.accounts.receipt;
        receipt.order_id = order_id;
        receipt.payer = ctx.accounts.buyer.key();
        receipt.device = device.key();
        receipt.sku = item.sku.clone();
        receipt.currency_mint = Some(ctx.accounts.mint.key());
        receipt.amount_paid = amount;
        receipt.fee_paid = fee;
        receipt.status = RECEIPT_PAID_PENDING_ACK;
        receipt.created_ts = now;
        receipt.expires_ts = expires_ts;
        receipt.bump = ctx.bumps.receipt;

        emit!(PaymentExecuted {
            order_id,
            device: device.key(),
            device_wallet: device.device_wallet,
            payer: receipt.payer,
            sku: item.sku.clone(),
            currency_mint: receipt.currency_mint,
            qty,
            amount,
            fee,
            ts: now,
        });
        Ok(())
    }

    /// Signed by `device_wallet` to attest on-chain that a paid order was physically fulfilled.
    pub fn confirm_fulfillment(ctx: Context<ConfirmFulfillment>) -> Result<()> {
        let receipt = &mut ctx.accounts.receipt;
        require!(
            receipt.status == RECEIPT_PAID_PENDING_ACK,
            ElectrorexError::ReceiptAlreadyFulfilled
        );
        receipt.status = RECEIPT_FULFILLED;
        let now = Clock::get()?.unix_timestamp;

        emit!(OrderFulfilled {
            order_id: receipt.order_id,
            device: ctx.accounts.device.key(),
            device_wallet: ctx.accounts.device.device_wallet,
            ts: now,
        });
        Ok(())
    }

    /// Direct SOL withdrawal by `owner_authority` to any chosen destination.
    pub fn withdraw_sol(ctx: Context<WithdrawSol>, amount: u64) -> Result<()> {
        let device_key = ctx.accounts.device.key();
        transfer_sol_from_vault(
            &ctx.accounts.sol_vault,
            &ctx.accounts.destination,
            &ctx.accounts.system_program,
            &device_key,
            ctx.bumps.sol_vault,
            amount,
        )?;

        emit!(FundsWithdrawn {
            device: device_key,
            destination: ctx.accounts.destination.key(),
            currency_mint: None,
            amount,
            is_sweep: false,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    /// Automated/API SOL sweep to the pre-authorized `payout_destination` only.
    pub fn sweep_sol(ctx: Context<SweepSol>, amount: u64) -> Result<()> {
        let auth = ctx.accounts.authority.key();
        require!(
            auth == ctx.accounts.config.admin || auth == ctx.accounts.device.owner_authority,
            ElectrorexError::UnauthorizedAdmin
        );
        require!(
            ctx.accounts.destination.key() == ctx.accounts.device.payout_destination,
            ElectrorexError::InvalidPayoutDestination
        );

        let device_key = ctx.accounts.device.key();
        transfer_sol_from_vault(
            &ctx.accounts.sol_vault,
            &ctx.accounts.destination,
            &ctx.accounts.system_program,
            &device_key,
            ctx.bumps.sol_vault,
            amount,
        )?;

        emit!(FundsWithdrawn {
            device: device_key,
            destination: ctx.accounts.destination.key(),
            currency_mint: None,
            amount,
            is_sweep: true,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    /// Direct SPL Token withdrawal by `owner_authority`.
    pub fn withdraw_spl(ctx: Context<WithdrawSpl>, amount: u64) -> Result<()> {
        transfer_spl_from_vault(
            &ctx.accounts.device,
            &ctx.accounts.device_vault_ata,
            &ctx.accounts.destination_ata,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(FundsWithdrawn {
            device: ctx.accounts.device.key(),
            destination: ctx.accounts.destination_ata.owner,
            currency_mint: Some(ctx.accounts.device_vault_ata.mint),
            amount,
            is_sweep: false,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    /// Automated/API SPL Token sweep strictly to `device.payout_destination`.
    pub fn sweep_spl(ctx: Context<SweepSpl>, amount: u64) -> Result<()> {
        let auth = ctx.accounts.authority.key();
        require!(
            auth == ctx.accounts.config.admin || auth == ctx.accounts.device.owner_authority,
            ElectrorexError::UnauthorizedAdmin
        );
        require!(
            ctx.accounts.destination_ata.owner == ctx.accounts.device.payout_destination,
            ElectrorexError::InvalidPayoutDestination
        );

        transfer_spl_from_vault(
            &ctx.accounts.device,
            &ctx.accounts.device_vault_ata,
            &ctx.accounts.destination_ata,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(FundsWithdrawn {
            device: ctx.accounts.device.key(),
            destination: ctx.accounts.destination_ata.owner,
            currency_mint: Some(ctx.accounts.device_vault_ata.mint),
            amount,
            is_sweep: true,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializePlatform<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    /// CHECK: Platform treasury receiving fee bps.
    pub treasury: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + PlatformConfig::INIT_SPACE,
        seeds = [b"config"],
        bump
    )]
    pub config: Account<'info, PlatformConfig>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(device_id_hash: [u8; 32])]
pub struct RegisterDevice<'info> {
    #[account(mut)]
    pub owner_authority: Signer<'info>,
    #[account(
        init,
        payer = owner_authority,
        space = 8 + DeviceAccount::INIT_SPACE,
        seeds = [b"device", owner_authority.key().as_ref(), &device_id_hash],
        bump
    )]
    pub device: Account<'info, DeviceAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetDevicePolicy<'info> {
    pub owner_authority: Signer<'info>,
    #[account(
        mut,
        has_one = owner_authority @ ElectrorexError::UnauthorizedOwner,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
}

#[derive(Accounts)]
#[instruction(sku_hash: [u8; 32])]
pub struct UpsertItem<'info> {
    #[account(mut)]
    pub owner_authority: Signer<'info>,
    #[account(
        has_one = owner_authority @ ElectrorexError::UnauthorizedOwner,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        init_if_needed,
        payer = owner_authority,
        space = 8 + CatalogItemAccount::INIT_SPACE,
        seeds = [b"item", device.key().as_ref(), &sku_hash],
        bump
    )]
    pub item: Account<'info, CatalogItemAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SignDeviceEvent<'info> {
    pub device_wallet: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, PlatformConfig>,
    #[account(
        mut,
        has_one = device_wallet @ ElectrorexError::UnauthorizedDevice,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
}

#[derive(Accounts)]
#[instruction(order_id: [u8; 16])]
pub struct ExecutePaymentSol<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, PlatformConfig>,
    #[account(
        mut,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        has_one = device,
        seeds = [b"item", device.key().as_ref(), &item.sku_hash],
        bump = item.bump
    )]
    pub item: Account<'info, CatalogItemAccount>,
    #[account(
        mut,
        seeds = [b"sol_vault", device.key().as_ref()],
        bump
    )]
    pub sol_vault: SystemAccount<'info>,
    /// CHECK: Verified against `config.treasury`.
    #[account(mut, address = config.treasury)]
    pub treasury: UncheckedAccount<'info>,
    #[account(
        init,
        payer = buyer,
        space = 8 + PaymentReceipt::INIT_SPACE,
        seeds = [b"receipt", device.key().as_ref(), &order_id],
        bump
    )]
    pub receipt: Account<'info, PaymentReceipt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_id: [u8; 16])]
pub struct ExecutePaymentSpl<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, PlatformConfig>,
    #[account(
        mut,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        has_one = device,
        seeds = [b"item", device.key().as_ref(), &item.sku_hash],
        bump = item.bump
    )]
    pub item: Account<'info, CatalogItemAccount>,
    pub mint: Account<'info, Mint>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = buyer
    )]
    pub buyer_ata: Account<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = device
    )]
    pub device_vault_ata: Account<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = config.treasury
    )]
    pub treasury_ata: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = buyer,
        space = 8 + PaymentReceipt::INIT_SPACE,
        seeds = [b"receipt", device.key().as_ref(), &order_id],
        bump
    )]
    pub receipt: Account<'info, PaymentReceipt>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ConfirmFulfillment<'info> {
    pub device_wallet: Signer<'info>,
    #[account(
        has_one = device_wallet @ ElectrorexError::UnauthorizedDevice,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        has_one = device,
        seeds = [b"receipt", device.key().as_ref(), &receipt.order_id],
        bump = receipt.bump
    )]
    pub receipt: Account<'info, PaymentReceipt>,
}

#[derive(Accounts)]
pub struct WithdrawSol<'info> {
    pub owner_authority: Signer<'info>,
    #[account(
        has_one = owner_authority @ ElectrorexError::UnauthorizedOwner,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        seeds = [b"sol_vault", device.key().as_ref()],
        bump
    )]
    pub sol_vault: SystemAccount<'info>,
    /// CHECK: Owner-signed withdrawal destination.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SweepSol<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, PlatformConfig>,
    #[account(
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        seeds = [b"sol_vault", device.key().as_ref()],
        bump
    )]
    pub sol_vault: SystemAccount<'info>,
    /// CHECK: Verified in handler against `device.payout_destination`.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WithdrawSpl<'info> {
    pub owner_authority: Signer<'info>,
    #[account(
        has_one = owner_authority @ ElectrorexError::UnauthorizedOwner,
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        token::authority = device
    )]
    pub device_vault_ata: Account<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = device_vault_ata.mint
    )]
    pub destination_ata: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SweepSpl<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, PlatformConfig>,
    #[account(
        seeds = [b"device", device.owner_authority.as_ref(), &device.device_id_hash],
        bump = device.bump
    )]
    pub device: Account<'info, DeviceAccount>,
    #[account(
        mut,
        token::authority = device
    )]
    pub device_vault_ata: Account<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = device_vault_ata.mint
    )]
    pub destination_ata: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
