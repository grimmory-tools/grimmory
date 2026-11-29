UPDATE book_metadata
SET series_number = NULL
WHERE series_number IS NOT NULL
  AND (series_name IS NULL OR TRIM(series_name) = '');
