ALTER TABLE book
    ADD CONSTRAINT uq_book_cover_hash
    UNIQUE IF NOT EXISTS
    (
        book_cover_hash
    );