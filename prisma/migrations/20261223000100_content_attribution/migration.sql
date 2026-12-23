-- Older ownership and admin rights do not establish authorship. Leave missing attribution unknown.

ALTER TABLE "Wishlist" ADD COLUMN "titleAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Wishlist_titleAuthorId_idx" ON "Wishlist"("titleAuthorId");

ALTER TABLE "Wishlist" ADD COLUMN "descriptionAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Wishlist_descriptionAuthorId_idx" ON "Wishlist"("descriptionAuthorId");

ALTER TABLE "Wish" ADD COLUMN "titleAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Wish_titleAuthorId_idx" ON "Wish"("titleAuthorId");

ALTER TABLE "Wish" ADD COLUMN "descriptionAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Wish_descriptionAuthorId_idx" ON "Wish"("descriptionAuthorId");

ALTER TABLE "Wish" ADD COLUMN "urlAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Wish_urlAuthorId_idx" ON "Wish"("urlAuthorId");

ALTER TABLE "Media" ADD COLUMN "uploaderId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Media_uploaderId_idx" ON "Media"("uploaderId");

ALTER TABLE "GuestLink" ADD COLUMN "labelAuthorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "GuestLink_labelAuthorId_idx" ON "GuestLink"("labelAuthorId");
