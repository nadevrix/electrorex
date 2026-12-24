-- An address approved twice, once with capital letters and once without, counted as two contracts:
-- removing or narrowing one of them left the other in force. The newest one stays, written in lower case.
DELETE FROM server_contracts older
 USING server_contracts newer
 WHERE older.server_id = newer.server_id
   AND lower(older.contract_address) = lower(newer.contract_address)
   AND (older.created_at, older.id) < (newer.created_at, newer.id);

UPDATE server_contracts SET contract_address = lower(contract_address) WHERE contract_address <> lower(contract_address);
