-- Elimina indecsii din 03_indexes.sql. Se foloseste DOAR pe baza de test "carrental_perf",
-- ca sa se poata repeta masuratorile "inainte de indecsi".
DROP INDEX IF EXISTS idx_rentals_user_id;
DROP INDEX IF EXISTS idx_payments_rental_id;
DROP INDEX IF EXISTS idx_users_email_lower;
DROP INDEX IF EXISTS idx_payments_data_plata;

ANALYZE;
