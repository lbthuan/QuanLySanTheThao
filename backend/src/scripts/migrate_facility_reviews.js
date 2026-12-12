import { pathToFileURL } from 'url';
import { getPool } from '../core/config/db.js';

/**
 * Bảng đánh giá cơ sở sân (mỗi người chơi một đánh giá cho mỗi cơ sở).
 */
export async function runFacilityReviewMigration() {
  const pool = await getPool();
  console.log('--- Bắt đầu Migration: Đánh giá cơ sở sân ---');

  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'facility_reviews')
    BEGIN
      CREATE TABLE [dbo].[facility_reviews] (
        [review_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [facility_id] INT NOT NULL,
        [reviewer_id] INT NOT NULL,
        [rating] INT NOT NULL CHECK ([rating] BETWEEN 1 AND 5),
        [tags] NVARCHAR(500) NULL,
        [comment] NVARCHAR(1000) NULL,
        [created_at] DATETIME NOT NULL DEFAULT GETDATE(),
        [updated_at] DATETIME NULL,
        CONSTRAINT [FK_facility_reviews_facility] FOREIGN KEY ([facility_id]) REFERENCES [dbo].[facilities]([facility_id]),
        CONSTRAINT [FK_facility_reviews_reviewer] FOREIGN KEY ([reviewer_id]) REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [UQ_facility_reviews_pair] UNIQUE ([facility_id], [reviewer_id])
      );
      CREATE INDEX [IX_facility_reviews_facility] ON [dbo].[facility_reviews]([facility_id], [created_at] DESC);
    END
  `);

  console.log('--- Hoàn thành Migration: Đánh giá cơ sở sân ---');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runFacilityReviewMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration thất bại:', err);
      process.exit(1);
    });
}
