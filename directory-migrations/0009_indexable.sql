-- Whether a public server's owner let search engines index its pages (Admin → Server → Who can see it). Kept here as
-- well as in the server's own settings (INDEXABLE) so /sitemap.xml can list them without asking every server.
ALTER TABLE servers ADD COLUMN indexable INTEGER NOT NULL DEFAULT 0;
