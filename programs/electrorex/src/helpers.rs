use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer as sol_transfer, Transfer as SolTransfer};
use anchor_spl::token::{self, Token, TokenAccount, Transfer as SplTransfer};

use crate::constants::SECONDS_PER_DAY;
use crate::errors::ElectrorexError;
use crate::state::DeviceAccount;

/// Validates kill switch, daily UTC quota window, and monotonic nonce for device-signed actions.
pub fn validate_and_advance_device(
    device: &mut Account<DeviceAccount>,
    now: i64,
    nonce: u64,
) -> Result<()> {
    require!(device.is_active, ElectrorexError::DeviceInactive);

    let current_day = now / SECONDS_PER_DAY;
    let last_day = device.last_reset_ts / SECONDS_PER_DAY;
    if current_day > last_day {
        device.daily_tx_count = 0;
        device.last_reset_ts = now;
    }

    require!(
        device.daily_tx_count < device.max_daily_tx,
        ElectrorexError::DailyLimitExceeded
    );
    require!(nonce > device.device_nonce, ElectrorexError::InvalidNonce);

    device.daily_tx_count = device
        .daily_tx_count
        .checked_add(1)
        .ok_or(ElectrorexError::ArithmeticOverflow)?;
    device.device_nonce = nonce;
    Ok(())
}

/// Computes `(fee, net)` for a payment amount and fee rate in basis points.
pub fn compute_fee_split(amount: u64, fee_bps: u16) -> Result<(u64, u64)> {
    let fee = (amount as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(ElectrorexError::ArithmeticOverflow)?
        / 10_000u128;
    let fee_u64 = u64::try_from(fee).map_err(|_| ElectrorexError::ArithmeticOverflow)?;
    let net = amount
        .checked_sub(fee_u64)
        .ok_or(ElectrorexError::ArithmeticOverflow)?;
    Ok((fee_u64, net))
}

/// Transfers native SOL from a device's `sol_vault` PDA using PDA signer seeds.
pub fn transfer_sol_from_vault<'info>(
    sol_vault: &SystemAccount<'info>,
    destination: &UncheckedAccount<'info>,
    system_program: &Program<'info, System>,
    device_key: &Pubkey,
    vault_bump: u8,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, ElectrorexError::ZeroAmount);
    let balance = sol_vault.lamports();
    require!(balance >= amount, ElectrorexError::InsufficientVaultBalance);

    let remaining = balance
        .checked_sub(amount)
        .ok_or(ElectrorexError::ArithmeticOverflow)?;
    if remaining > 0 {
        let rent_min = Rent::get()?.minimum_balance(0);
        require!(remaining >= rent_min, ElectrorexError::RentViolation);
    }

    let seeds: &[&[u8]] = &[b"sol_vault", device_key.as_ref(), &[vault_bump]];
    let signer_seeds = &[seeds];

    let ctx = CpiContext::new_with_signer(
        system_program.to_account_info(),
        SolTransfer {
            from: sol_vault.to_account_info(),
            to: destination.to_account_info(),
        },
        signer_seeds,
    );
    sol_transfer(ctx, amount)
}

/// Transfers SPL tokens from a device's PDA-owned TokenAccount using `DeviceAccount` signer seeds.
pub fn transfer_spl_from_vault<'info>(
    device: &Account<'info, DeviceAccount>,
    device_vault_ata: &Account<'info, TokenAccount>,
    destination_ata: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, ElectrorexError::ZeroAmount);
    require!(
        device_vault_ata.amount >= amount,
        ElectrorexError::InsufficientVaultBalance
    );

    let seeds: &[&[u8]] = &[
        b"device",
        device.owner_authority.as_ref(),
        &device.device_id_hash,
        &[device.bump],
    ];
    let signer_seeds = &[seeds];

    let ctx = CpiContext::new_with_signer(
        token_program.to_account_info(),
        SplTransfer {
            from: device_vault_ata.to_account_info(),
            to: destination_ata.to_account_info(),
            authority: device.to_account_info(),
        },
        signer_seeds,
    );
    token::transfer(ctx, amount)
}
