// Security Rules Verification Specification for Dirty Dozen Payloads
// Designed for @firebase/rules-unit-testing validation against firestore.rules

export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  rationale: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Role on User Create',
    collectionPath: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'incoming().role == "admin" rejected for non-admin user.',
  },
  {
    id: 2,
    name: 'Role Escalation via User Update',
    collectionPath: '/users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'affectedKeys().hasOnly excludes role for non-admin updates.',
  },
  {
    id: 3,
    name: 'Cross-User PII Read',
    collectionPath: '/users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only isOwner(userId) or isAdmin() may read PII profile.',
  },
  {
    id: 4,
    name: 'Unverified Email Spoof',
    collectionPath: '/properties/prop_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isBootstrappedAdmin() mandates email_verified == true.',
  },
  {
    id: 5,
    name: 'Non-Admin Property Creation',
    collectionPath: '/properties/prop_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only isAdmin() can create properties.',
  },
  {
    id: 6,
    name: 'Draft Property Leakage on List',
    collectionPath: '/properties',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'allow list requires resource.data.publishStatus == "published" for non-admins.',
  },
  {
    id: 7,
    name: 'Shadow Ghost Field Injection',
    collectionPath: '/properties/prop_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'data.keys().hasOnly(...) blocks undeclared fields like isVerified.',
  },
  {
    id: 8,
    name: 'ID Poisoning',
    collectionPath: '/properties/bad$id..123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidId() enforces ^[a-zA-Z0-9_\\-]+$ and max 128 chars.',
  },
  {
    id: 9,
    name: 'Resource Exhaustion Oversized Media',
    collectionPath: '/properties/prop_01/media/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'imageUrl.size() <= 350000 blocks >350KB strings.',
  },
  {
    id: 10,
    name: 'Forged Inquiry Owner',
    collectionPath: '/inquiries/inq_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'incoming().userId == request.auth.uid enforces sender identity.',
  },
  {
    id: 11,
    name: 'Inquiry Status Shortcutting',
    collectionPath: '/inquiries/inq_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Create enforces status == "new"; only admin can update status.',
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery',
    collectionPath: '/inquiries/inq_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'createdAt == request.time and updatedAt == request.time prevent backdating.',
  },
  {
    id: 13,
    name: 'Cross-User Recent Search Access',
    collectionPath: '/users/victim_uid/recentSearches/rs_01',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only isOwner(userId) may read or write their own recentSearches.',
  },
  {
    id: 14,
    name: 'Recent Search Shadow Field Injection',
    collectionPath: '/users/attacker_uid/recentSearches/rs_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidRecentSearch enforces strict hasAll/hasOnly keys on both root and filters map.',
  },
  {
    id: 15,
    name: 'Cross-User Price Alert Access',
    collectionPath: '/users/victim_uid/priceAlerts/pa_01',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only isOwner(userId) may read, create, update, or delete their own priceAlerts.',
  },
  {
    id: 16,
    name: 'Price Alert Shadow Field & Bounds Violation',
    collectionPath: '/users/attacker_uid/priceAlerts/pa_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidPriceAlert enforces strict keys, bounded knownMatchingIds (<= 100), and server timestamps.',
  },
  {
    id: 17,
    name: 'Non-Admin Property Unit Inventory Tampering',
    collectionPath: '/properties/prop_01/units/u101',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only isAdmin() may create or update Flats, Villas, or Plots inside /units.',
  },
  {
    id: 18,
    name: 'Invalid Unit SellerType or Payment Plan Injection',
    collectionPath: '/properties/prop_01/units/u101',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidPropertyUnit restricts sellerType to [Builder Unit, Investor Unit, Landlord Unit, Resale] and paymentPlans via allowlist.',
  },
];
