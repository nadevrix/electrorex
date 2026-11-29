use anchor_lang::prelude::*;

#[event]
pub struct PlatformInitialized {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub fee_bps: u16,
}

#[event]
pub struct DeviceRegistered {
    pub device: Pubkey,
    pub owner_authority: Pubkey,
    pub device_wallet: Pubkey,
    pub payout_destination: Pubkey,
    pub route: String,
    pub max_daily_tx: u32,
}

#[event]
pub struct DevicePolicyUpdated {
    pub device: Pubkey,
    pub is_active: bool,
    pub max_daily_tx: u32,
    pub payout_destination: Pubkey,
}

#[event]
pub struct ItemUpserted {
    pub device: Pubkey,
    pub item: Pubkey,
    pub sku: String,
    pub currency_mint: Option<Pubkey>,
    pub price_amount: u64,
    pub is_active: bool,
}

#[event]
pub struct DeviceEventSigned {
    pub device: Pubkey,
    pub device_wallet: Pubkey,
    pub kind: u8,
    pub item_code: String,
    pub amount: u64,
    pub payload_hash: [u8; 32],
    pub nonce: u64,
    pub ts: i64,
}

#[event]
pub struct PaymentExecuted {
    pub order_id: [u8; 16],
    pub device: Pubkey,
    pub device_wallet: Pubkey,
    pub payer: Pubkey,
    pub sku: String,
    pub currency_mint: Option<Pubkey>,
    pub qty: u64,
    pub amount: u64,
    pub fee: u64,
    pub ts: i64,
}

#[event]
pub struct OrderFulfilled {
    pub order_id: [u8; 16],
    pub device: Pubkey,
    pub device_wallet: Pubkey,
    pub ts: i64,
}

#[event]
pub struct FundsWithdrawn {
    pub device: Pubkey,
    pub destination: Pubkey,
    pub currency_mint: Option<Pubkey>,
    pub amount: u64,
    pub is_sweep: bool,
    pub ts: i64,
}
