-- Vocabulario de foods_fts para corregir errores de tipeo (plan 10). Lee el índice: no guarda datos ni lleva triggers.
CREATE VIRTUAL TABLE `foods_fts_vocab` USING fts5vocab(`foods_fts`, 'row');
