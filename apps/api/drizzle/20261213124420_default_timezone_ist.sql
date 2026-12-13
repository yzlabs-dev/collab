-- New accounts get their timezone from `DEFAULT_TIMEZONE` at insert time
-- (bootstrap and OAuth), because rebuilding this table to change the column
-- default fails under D1's deferred foreign keys. Existing accounts that never
-- chose a zone move to IST with this one-time update.
UPDATE `users` SET `timezone` = 'Asia/Kolkata' WHERE `timezone` = 'UTC';
