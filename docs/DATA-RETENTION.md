# HotelOS data retention and access policy

Effective implementation policy: no automatic deletion of guest, stay, payment, issued document or audit history. This preserves financial/document references and avoids inventing a legal retention duration. It is not a legal compliance determination.

Guest identity/passport records are accessible only to active ADMIN/RECEPTIONIST accounts. Issued PDFs retain selected guest name/nationality and actual stay details; passport numbers are deliberately excluded. Chef and housekeeper roles cannot read documents. Logos, PDF bytes, frozen print HTML and snapshots are stored in PostgreSQL and included in database backups.

Issued documents are immutable. A correction produces a new number with a reason and predecessor link; superseded copies remain in history. Audit responses expose only safe summaries. Runtime database credentials cannot edit/delete audit events or document content. Retention must include old backups, downloaded PDFs and any physical copies, which are outside application revocation.

Before operational use, the hotel owner must record approved durations and authority for guest/passport data, stay/payment records, documents, audit logs and backup copies; identify applicable contractual/statutory requirements; define access review and incident contacts; and approve a deletion/hold process. There is no ordinary delete endpoint for this purpose. An authorized maintenance procedure must account for restrictive relationships, immutable documents, legal holds and recovery copies; it is pending implementation after that policy decision.

Backup defaults retain program-owned local archives for 30 days (configurable 7–3650); this operational setting is not a guest-data legal retention rule. Daily encrypted off-host copies require independent storage retention/versioning and access controls. Operators must ensure expiry on that destination as well as the local archive directory. Never keep decryption private keys with the backups they unlock.
