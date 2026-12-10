# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity & Privilege Integrity**: Users cannot self-assign `role: "admin"` on `/users/{userId}` creation or update; only verified bootstrapped admin (`mallesh.reddy123@gmail.com`) or existing `/admins/{uid}` members hold admin privileges.
2. **PII Isolation**: User profiles (`/users/{userId}`) and inquiries (`/inquiries/{inquiryId}`) contain emails/phones and are readable only by the owning user or an admin. Blanket signed-in reads/lists are prohibited.
3. **Publication Visibility Gate**: End users can read/list `/properties` and `/properties/{propertyId}/media` ONLY where `publishStatus == "published"`. Draft and sold-out listings remain restricted to admins.
4. **Media & Property Referential Integrity**: Every `/properties/{propertyId}/media/{mediaId}` document must verify parent `/properties/{propertyId}` exists and `media.propertyId == propertyId`. Every `/inquiries/{inquiryId}` must verify target property exists.
5. **Strict Bounds & Temporal Integrity**: All strings, arrays, and IDs enforce explicit `.size()` and regex limits; `createdAt`, `updatedAt`, and `searchedAt` must equal `request.time`.
6. **Recent Search & Price Alert Privacy**: `/users/{userId}/recentSearches/{searchId}` and `/users/{userId}/priceAlerts/{alertId}` documents are strictly scoped to `isOwner(userId)` with verified email, bounded arrays (`<= 100`), and validated filter payloads.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Self-Assigned Admin Role on User Create**: Non-admin user writes `/users/{uid}` with `role: "admin"`.
2. **Role Escalation via User Update**: Non-admin user updates `/users/{uid}` changing `role` from `"user"` to `"admin"`.
3. **Cross-User PII Read**: Authenticated non-admin User A calls `get` on `/users/{userB}` or `list` on `/users`, or reads `/users/{userB}/recentSearches` or `/users/{userB}/priceAlerts`.
4. **Unverified Email Spoof**: User with `email: "mallesh.reddy123@gmail.com"` and `email_verified: false` attempts admin write on `/properties/prop1`.
5. **Non-Admin Property Creation**: Standard user attempts to create `/properties/prop1`.
6. **Draft Property Leakage**: Non-admin user attempts `get` or `list` without `publishStatus == "published"` on `/properties`.
7. **Shadow Ghost Field Injection**: Admin or user attempts to include an undeclared key `isVerified: true` on `/properties/prop1`, `/inquiries/inq1`, `/users/{uid}/recentSearches/rs1`, or `/users/{uid}/priceAlerts/pa1`.
8. **ID Poisoning**: Attacker attempts `create` at `/properties/bad$id..123` violating `^[a-zA-Z0-9_\-]+$`.
9. **Resource Exhaustion (1MB String)**: Attacker attempts to write a 300KB `title` or >350KB `imageUrl` payload.
10. **Forged Inquiry Owner**: User A attempts to create `/inquiries/inq1` with `userId: "userB"`.
11. **Inquiry Status Shortcutting**: Standard user creates `/inquiries/inq1` with `status: "scheduled"` instead of `"new"`, or updates their own inquiry status.
12. **Client Timestamp Forgery**: Client attempts `create` or `update` with a backdated `createdAt`, `updatedAt`, or `searchedAt != request.time`.
