# Laporan Penyesuaian Backend (`ceciz-backend`) — Sinkronisasi PRD v1.4

**Tanggal:** 7 Desember 2026  
**Repositori:** `ceciz-backend` (Node.js 20+ · Express 5.2 · Prisma 7.10 · PostgreSQL Neon · Better Auth 1.7)  
**Dokumen Acuan:**
- `_v1_4__PRD_Gabungan_System_Integration.md` (PRD Gabungan v1.4)
- `_v1_4__PRD_Group_A_Buyer_Side.md` (PRD Group A — Buyer Side v1.4)

---

## 1. Ringkasan Eksekutif

Seluruh gap antara implementasi aktual `ceciz-backend` dengan spesifikasi bisnis, kontrak database, keamanan (RBAC & gatekeeping), serta kontrak REST API pada **PRD Gabungan v1.4** dan **PRD Group A v1.4** telah diperbaiki dan diselaraskan.

Seluruh perubahan menjaga kompatibilitas mundur (*backward compatibility*) terhadap endpoint dan respons yang sudah dikonsumsi oleh `ceciz-fe-admin` dan `ceciz-fe-buyer`, sekaligus menambahkan model, endpoint, middleware, dan dokumentasi OpenAPI 3.1 yang dipersyaratkan v1.4.

---

## 2. Perubahan Skema Database & Autentikasi

### 2.1 Prisma Schema (`prisma/schema.prisma`) & Migrasi SQL
Migrasi disiapkan di `prisma/migrations/20261207190000_prd_v1_4_alignment/migration.sql`:

| Model / Enum | Perubahan | Tujuan (Acuan PRD v1.4) |
| :--- | :--- | :--- |
| `enum BuyerApprovalStatus` | Baru: `UNSUBMITTED`, `PENDING`, `APPROVED`, `REJECTED` | Membedakan buyer baru yang belum mengisi form LINE vs menunggu ACC admin (§5.2) |
| `enum AuditAction` | Baru: `APPROVE_BUYER`, `REJECT_BUYER`, `APPROVE_PAYMENT`, `REJECT_PAYMENT`, `WAIVE_PENALTY`, `OPER_SLOT`, `DELETE_CASHFLOW` | Jejak audit permanen untuk seluruh aksi sensitif admin (§5.2 & §7) |
| `enum NotificationType` | Tambah: `BUYER_ACCOUNT_APPROVED`, `BUYER_ACCOUNT_REJECTED` | Notifikasi hasil persetujuan/penolakan akun buyer baru (§5.2 & Group A §6.7) |
| `model User` | Tambah `dnLine`, `modulePermissions (Json?)`, relasi `auditLogs`; ubah `approvalStatus` ke `BuyerApprovalStatus @default(UNSUBMITTED)` | Verifikasi identitas member LINE (`DN LINE`, `ID LINE`, `GO_1/GO_2`) & izin granular Staff (§5.2) |
| `model Batch` | Tambah `rateSeller`, `tagihanPc`, `tagihanFreebies`, `doneLaba`, `doneLabaAt` | Pemisahan kurs seller vs kurs buyer, auto-call Tagihan PC dari WH, pengurangan Tagihan Freebies pada Laba Bersih, & arsip DONE LABA (§5.2) |
| `model Tracking` | Tambah `isBilled (Boolean @default(false))` | Checklist admin 'Tagihan' pada form `+ Tambah Tracking` (§5.2) |
| `model TaxInvoice` | Tambah `penaltyWaived`, `penaltyWaivedReason`, `penaltyWaivedAt`, `penaltyWaivedById` | Mendukung status waive denda tax di sisi buyer & admin (Group A §6.5) |
| `model WhInvoice` (`wh_invoices`) | Model baru (`whInvoiceTotal`, `coveredBatchIds`, `allocationRatio`, `allocatedAmount`, `invoiceDate`, `notes`) | Distribusi proporsional Tagihan PC dari WH ke kolom `tagihanPc` batch (§5.2 & §5.5) |
| `model AuditLog` (`audit_logs`) | Model baru append-only (`userId`, `action`, `targetId`, `reason`, `metadata`, `createdAt`) | Audit trail permanen lintas modul admin (§5.2 & §7) |

### 2.2 Better Auth (`src/lib/auth.ts`)
- Menambahkan `dnLine` dan `modulePermissions` pada `user.additionalFields`.
- Memperbarui nilai `approvalStatus` menjadi `["UNSUBMITTED", "PENDING", "APPROVED", "REJECTED"]` dengan default `"UNSUBMITTED"`.

---

## 3. Keamanan, Gatekeeping, RBAC & Audit Trail

| Komponen | File | Fungsi |
| :--- | :--- | :--- |
| **Buyer Approval Gatekeeping** | `src/middleware/requireApprovedBuyer.ts` | Memblokir seluruh endpoint transaksi buyer (`batches`, `orders`, `invoices`, `payments`, `tax`, `tracking`, `history`, `po-albums`) jika `approvalStatus !== APPROVED`. Mengembalikan HTTP `403` dengan kode spesifik: `BUYER_ACCOUNT_UNSUBMITTED`, `BUYER_ACCOUNT_PENDING`, atau `BUYER_ACCOUNT_REJECTED` (beserta `rejectReason`). |
| **Granular Staff Permissions** | `src/middleware/requirePermission.ts` | Menegakkan matriks izin Staff sesuai PRD v1.4 §3: `OWNER` selalu lolos; `STAFF` default CRU Batch (tanpa `DELETE`), CRUD Tracking, Read PO Album & Rekapan Jajan, Approve Buyer, dan diblokir dari Cashflow/Financial kecuali diaktifkan di `User.modulePermissions`. |
| **Append-Only Audit Service** | `src/services/audit.service.ts` | Mencatat aksi sensitif secara permanen ke tabel `audit_logs` (mendukung eksekusi dalam transaksi Prisma `$transaction` maupun standalone). |

---

## 4. Penyesuaian Modul Buyer (PRD Group A v1.4)

| Modul | File Utama | Perubahan |
| :--- | :--- | :--- |
| **Pengajuan Akun Member LINE** | `src/modules/buyer/profile/profile.{schema,service,controller,routes}.ts` | Menambahkan `POST /api/v1/buyer/account-request` dan `GET /api/v1/buyer/account-request/status` (menerima `dn_line`/`dnLine`, `id_line`/`idLine`, `line_group`/`lineGroup` `GO_1`/`GO_2`; transisi `UNSUBMITTED`/`REJECTED` → `PENDING`). Menambahkan `dnLine` pada `GET/PATCH /api/v1/buyer/me`. |
| **PO Album / CO Web (Read-Only)** | `src/modules/buyer/po-albums/po-albums.{schema,service,controller,routes}.ts` | Modul baru read-only: `GET /api/v1/buyer/po-albums` dan `GET /api/v1/buyer/po-albums/:id` menampilkan total harga, nominal & metode DP/FP, status pelunasan (`UNPAID`/`DP_PAID`/`LUNAS`), sisa tagihan, dan status tracking 7 tahap. |
| **Gatekeeping Transaksi** | `src/modules/buyer/{batches,orders,invoices,payments,tax,tracking,history,po-albums}/*.routes.ts` | Memasang middleware `requireApprovedBuyer` di seluruh endpoint transaksi buyer. |
| **Gating Harga Batch JP** | `src/modules/buyer/{batches,orders,invoices}/*.service.ts` | Untuk `countryCode === JP`, pengecekan harga secara ketat menggunakan `hargaJualPerBuyer` (dan `invoice.jpHargaJual`) tanpa fallback ke `hargaPerBuyer`. |
| **Tagihan Tax & Riwayat** | `src/modules/buyer/tax/tax.service.ts`, `src/modules/buyer/history/history.service.ts` | Menghormati `penaltyWaived` pada kalkulasi denda tax; menggabungkan riwayat `TaxPayment` yang disetujui ke timeline `GET /api/v1/buyer/history/payments` bersama batch `Payment` (`payment_type: "BATCH" \| "TAX"`). |

---

## 5. Penyesuaian Modul Admin & Modul Baru (PRD Gabungan v1.4)

| Modul | File Utama | Perubahan |
| :--- | :--- | :--- |
| **Batch & Rekapan Jajan (Auto-Invoice)** | `src/modules/admin/batches/batches.{schema,service,controller,routes}.ts` | • Persist `rateSeller` & `tagihanFreebies`; rumus `labaBersih` mengurangkan `tagihanFreebies` di seluruh negara.<br>• Auto-create 1 `Invoice` gabungan per buyer + deadline `deadlineBatchHours` (default 24 jam) & notifikasi `INVOICE_NEW` 1× saat `POST /api/v1/admin/batches` (khusus JP menunggu `hargaJualPerBuyer` terisi).<br>• Endpoint baru `PATCH /api/v1/admin/batches/:id/reassign-slot` (**Oper Slot**, tetap editable walau status `PAID`, tercatat di `AuditLog` `OPER_SLOT`, **tanpa** notifikasi ke buyer).<br>• Endpoint baru `PATCH /api/v1/admin/batches/:id/done-laba` (khusus `OWNER`).<br>• `DELETE /api/v1/admin/batches/:id` dibatasi khusus `OWNER` (Staff hanya CRU). |
| **Tagihan PC dari WH (Multi-Batch)** | `src/modules/admin/wh-invoices/wh-invoices.{schema,service,controller,routes,test}.ts` | Modul baru: `GET /api/v1/admin/wh-invoices/preview`, `POST /api/v1/admin/wh-invoices`, dan `GET /api/v1/admin/wh-invoices`. Menghitung `allocationRatio` & `allocatedAmount` secara proporsional berdasarkan total `pcs` per batch dan otomatis mengupdate kolom `Batch.tagihanPc` dalam satu transaksi. |
| **Tracking Barang (`+ Tambah Tracking`)** | `src/modules/admin/tracking/tracking.{schema,service,controller,routes}.ts` | Menambahkan `POST /api/v1/admin/tracking` beserta dukungan checklist `isBilled` (`Tagihan`) dan guard `requirePermission("canTracking")`. |
| **Persetujuan Akun Buyer** | `src/modules/admin/buyer-approvals/buyer-approvals.{schema,service,controller,routes,test}.ts` | Menambahkan alias path PRD §5.5 (`/api/v1/admin/buyers/requests`, `/requests/stats`, `/:id`, `/:id/verify`, `/bulk-verify`), mendukung `dnLine` & status `UNSUBMITTED`, mengirim notifikasi `BUYER_ACCOUNT_APPROVED`/`REJECTED`, serta mencatat `AuditLog` (`APPROVE_BUYER`/`REJECT_BUYER`). |
| **Invoices, Payments, Cashflow** | `src/modules/admin/{invoices,payments,cashflow}/*` | Mencatat `AuditLog` pada `waivePenalty` (`WAIVE_PENALTY`), verifikasi pembayaran (`APPROVE_PAYMENT`/`REJECT_PAYMENT`), dan hapus cashflow (`DELETE_CASHFLOW`); melindungi rute Cashflow dengan `requirePermission("canManageCashflow")`. |
| **Settings, Roles & PO Albums** | `src/modules/admin/{settings,roles,po-albums}/*` | Menyelaraskan 13 tier default `feeRekapTiers` sesuai PRD §5.3 & alias `maxCheckoutDays` di Settings; mendukung `modulePermissions` pada staff di Roles; membatasi write PO Album dengan `requirePermission("canWritePoAlbum")`. |
| **Server & OpenAPI 3.1** | `src/server.ts`, `src/docs/openapi.ts` | Mendaftarkan `adminWhInvoicesRouter` & `buyerPoAlbumsRouter`; memperbaiki enum OpenAPI (`TrackingStatus` 7 tahap, `OrderStatus`, `InvoiceStatus`, `TaxInvoiceStatus`, `BuyerApprovalStatus`) serta mendokumentasikan seluruh endpoint v1.4. |

---

## 6. Ringkasan Endpoint Baru / Diperbarui

| Method | Path | Akses | Keterangan |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/buyer/account-request` | `BUYER` | Kirim pengajuan akun member LINE (`dn_line`, `id_line`, `line_group`) |
| `GET` | `/api/v1/buyer/account-request/status` | `BUYER` | Cek status verifikasi akun (`UNSUBMITTED`/`PENDING`/`APPROVED`/`REJECTED`) |
| `GET` | `/api/v1/buyer/po-albums` | `BUYER` (`APPROVED`) | List read-only PO Album / CO Web milik buyer |
| `GET` | `/api/v1/buyer/po-albums/:id` | `BUYER` (`APPROVED`) | Detail read-only PO Album milik buyer |
| `GET` | `/api/v1/admin/buyers/requests` | `OWNER`, `STAFF` (`canApproveBuyer`) | Alias PRD §5.5 list pengajuan akun buyer |
| `GET` | `/api/v1/admin/buyers/requests/stats` | `OWNER`, `STAFF` (`canApproveBuyer`) | Alias PRD §5.5 statistik pengajuan akun buyer |
| `GET` | `/api/v1/admin/buyers/:id` | `OWNER`, `STAFF` (`canApproveBuyer`) | Detail pengajuan akun buyer |
| `PATCH` | `/api/v1/admin/buyers/:id/verify` | `OWNER`, `STAFF` (`canApproveBuyer`) | Approve/Reject buyer + notifikasi + AuditLog |
| `POST` | `/api/v1/admin/buyers/bulk-verify` | `OWNER`, `STAFF` (`canApproveBuyer`) | Approve/Reject massal + notifikasi + AuditLog |
| `PATCH` | `/api/v1/admin/batches/:id/reassign-slot` | `OWNER` | Oper Slot (tetap bisa saat `PAID`, AuditLog, tanpa notifikasi) |
| `PATCH` | `/api/v1/admin/batches/:id/done-laba` | `OWNER` | Toggle status `doneLaba` pada batch |
| `POST` | `/api/v1/admin/tracking` | `OWNER`, `STAFF` (`canTracking`) | Form `+ Tambah Tracking` (7 tahap + `isBilled`) |
| `GET` | `/api/v1/admin/wh-invoices/preview` | `OWNER` | Preview distribusi proporsional Tagihan PC dari WH |
| `POST` | `/api/v1/admin/wh-invoices` | `OWNER` | Simpan Tagihan PC dari WH & auto-update `Batch.tagihanPc` |
| `GET` | `/api/v1/admin/wh-invoices` | `OWNER` | Riwayat Tagihan PC dari WH |

---

## 7. Hasil Verifikasi Teknis

| Pemeriksaan | Perintah | Status | Detail |
| :--- | :--- | :--- | :--- |
| Prisma Client Generate | `pnpm db:generate` | ✅ Lulus | Prisma Client 7.10.0 ter-generate tanpa error |
| TypeScript Typecheck | `pnpm typecheck` | ✅ Lulus | 0 error (`tsc --noEmit`) |
| Production Build | `pnpm build` | ✅ Lulus | `dist/server.js` (594.95 KB) berhasil di-build via `tsup` |
| Automated Test Suite | `pnpm test` | ✅ Lulus | **18/18 test files lulus, 128/128 tests lulus** (unit & supertest integration tests dengan mocked Prisma/Auth) |

---

## 8. Langkah Tindak Lanjut (Deployment & Integrasi)

1. **Migrasi Database Neon**: Jalankan perintah berikut di `C:\Capstone\ceciz-backend` untuk menerapkan migrasi `20261207190000_prd_v1_4_alignment` ke PostgreSQL Neon bersama:
   ```bash
   pnpm db:deploy
   ```
2. **Integrasi Frontend Group A (`ceciz-fe-buyer`)**:
   - Gunakan `POST /api/v1/buyer/account-request` & `GET /api/v1/buyer/account-request/status` untuk alur form `Pengajuan akun` dan layar `Menunggu persetujuan admin`.
   - Konsumsi `GET /api/v1/buyer/po-albums` untuk halaman `/po-album` (read-only).
   - Tangani kode error `403` (`BUYER_ACCOUNT_UNSUBMITTED`, `BUYER_ACCOUNT_PENDING`, `BUYER_ACCOUNT_REJECTED`) untuk redirect otomatis ke halaman gatekeeping.
3. **Integrasi Frontend Group B (`ceciz-fe-admin`)**:
   - Hubungkan form `+ Tambah Tracking` ke `POST /api/v1/admin/tracking` (termasuk checkbox `isBilled`).
   - Hubungkan fitur **Oper Slot** di kolom Others Rekapan Jajan ke `PATCH /api/v1/admin/batches/:id/reassign-slot`.
   - Hubungkan modul **Tagihan PC dari WH** ke `/api/v1/admin/wh-invoices` (`/preview`, `POST`, `GET`).
