# Tripurari Travels ERP — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Single-admin zero-trust boundary: Only the verified bootstrapped admin email (`jhaashish054@gmail.com` with `email_verified == true`) or a UID registered in `/admins/{uid}` may read or write any business record.
2. Strict schema validation on every create and update: Unknown ("shadow") fields are rejected via `hasOnly()`.
3. Financial non-negativity: `agreedAmount >= 0`, `additionalCharges >= 0`, `discount >= 0`, `finalAmount >= 0`, `totalPaid >= 0`, `payment.amount > 0`, `expense.totalAmount >= 0`.
4. Odometer integrity: `startOdometer >= 0`, `endOdometer >= startOdometer`, `totalKm == endOdometer - startOdometer`.
5. Temporal integrity: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; `createdAt` is immutable on update.
6. Immutable audit log: `/auditLogs/{logId}` documents are append-only (`update` and `delete` denied).
7. Path ID hardening: All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` characters.
8. PII isolation: Customer mobiles/addresses and driver mobiles/licenses/addresses are strictly admin-only; no public or non-admin reads are permitted.

## 2. The "Dirty Dozen" Rejected Payloads
1. Unauthenticated read on `/customers` -> `PERMISSION_DENIED`.
2. Spoofed admin email with `email_verified: false` reading `/vehicles` -> `PERMISSION_DENIED`.
3. Non-admin authenticated user writing to `/admins/{theirUid}` -> `PERMISSION_DENIED`.
4. Shadow field injection on `/vehicles/{id}` (`isVerified: true`) -> `PERMISSION_DENIED`.
5. Negative payment amount (`amount: -500`) on `/payments/{id}` -> `PERMISSION_DENIED`.
6. Invalid odometer reading (`endOdometer < startOdometer`) on `/trips/{id}` -> `PERMISSION_DENIED`.
7. Negative expense total (`totalAmount: -100`) on `/expenses/{id}` -> `PERMISSION_DENIED`.
8. Client-forged `createdAt` timestamp on `/trips/{id}` -> `PERMISSION_DENIED`.
9. Mutating `createdAt` during an update on `/customers/{id}` -> `PERMISSION_DENIED`.
10. Deleting or updating an entry in `/auditLogs/{id}` -> `PERMISSION_DENIED`.
11. Poisoned document ID (`1500` chars or containing spaces/symbols) on `/drivers/{id}` -> `PERMISSION_DENIED`.
12. Oversized notes string (`> 1000` chars) on `/trips/{id}` -> `PERMISSION_DENIED`.
