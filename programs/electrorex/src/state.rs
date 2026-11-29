use anchor_lang::prelude::*;
use crate::constants::{MAX_ROUTE_LEN, MAX_SKU_LEN};

#[account]
#[derive(InitSpace)]
pub struct PlatformConfig {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub fee_bps: u16,
    pub is_paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct DeviceAccount {
    pub owner_authority: Pubkey,
    pub device_wallet: Pubkey,
    pub payout_destination: Pubkey,
    pub device_id_hash: [u8; 32],
    #[max_len(MAX_ROUTE_LEN)]
    pub route: String,
    pub is_active: bool,
    pub max_daily_tx: u32,
    pub daily_tx_count: u32,
    pub last_reset_ts: i64,
    pub device_nonce: u64,
    pub total_cash_sales: u64,
    pub cash_tx_count: u64,
    pub total_crypto_volume: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct CatalogItemAccount {
    pub device: Pubkey,
    pub sku_hash: [u8; 32],
    #[max_len(MAX_SKU_LEN)]
    pub sku: String,
    pub currency_mint: Option<Pubkey>,
    pub price_amount: u64,
    pub sales_count: u64,
    pub last_state_hash: [u8; 32],
    pub last_updated_ts: i64,
    pub is_active: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct PaymentReceipt {
    pub order_id: [u8; 16],
    pub payer: Pubkey,
    pub device: Pubkey,
    #[max_len(MAX_SKU_LEN)]
    pub sku: String,
    pub currency_mint: Option<Pubkey>,
    pub amount_paid: u64,
    pub fee_paid: u64,
    pub status: u8,
    pub created_ts: i64,
    pub expires_ts: i64,
    pub bump: u8,
}
