use anchor_lang::prelude::*;

#[error_code]
pub enum ElectrorexError {
    #[msg("Device route exceeds maximum length of 64 bytes")]
    RouteTooLong,
    #[msg("SKU or item code exceeds maximum length of 32 bytes")]
    SkuTooLong,
    #[msg("Platform fee basis points exceed maximum allowed (1000 bps)")]
    FeeTooHigh,
    #[msg("Platform is currently paused")]
    PlatformPaused,
    #[msg("Device is paused by Kill Switch")]
    DeviceInactive,
    #[msg("Device daily transaction hard cap exceeded")]
    DailyLimitExceeded,
    #[msg("Invalid non-monotonic device nonce")]
    InvalidNonce,
    #[msg("Caller is not authorized as device owner")]
    UnauthorizedOwner,
    #[msg("Caller is not authorized as device signer")]
    UnauthorizedDevice,
    #[msg("Caller is not authorized for platform sweep/admin")]
    UnauthorizedAdmin,
    #[msg("Sweep destination must match pre-authorized payout_destination")]
    InvalidPayoutDestination,
    #[msg("Item currency does not match payment instruction")]
    CurrencyMismatch,
    #[msg("Catalog item is currently inactive")]
    ItemInactive,
    #[msg("Quantity must be greater than zero")]
    InvalidQuantity,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Insufficient vault balance for withdrawal")]
    InsufficientVaultBalance,
    #[msg("Resulting vault balance would violate rent-exemption minimum")]
    RentViolation,
    #[msg("Payment receipt has already been fulfilled")]
    ReceiptAlreadyFulfilled,
    #[msg("Arithmetic overflow")]
    ArithmeticOverflow,
}
