/**
 * Contract-drift fixture for `GET /api/client/session`, contract 0.2.0.
 *
 * Shape copied from l4-cos api/src/routes/client-session.js at commit
 * 737f66fbdfff6cd7248488d53b2886a2b3743996 (feat(support): add M3b session
 * exchange runtime, #1049), unchanged on l4-cos origin/main 8ab3590 when copied.
 * Capability names come from api/src/lib/support-capabilities.js at the same
 * commit; the module projection follows the route (kb.read -> help,
 * support.case.* -> support, roadmap.read -> roadmap). Values are placeholders.
 *
 * When the route's response changes, update this fixture from the new commit and
 * the widget's SessionResponse type together; test/session-contract.test.ts fails
 * until they agree.
 */
export const clientSessionFixture = {
  contract_version: '0.2.0',
  subject: {
    tenant_id: 'tenant-fixture',
    company_id: 'company-fixture',
    contact_id: 'contact-fixture',
    product_key: 'civickit',
    instance_id: 'primary',
    product_tenant_id: 'product-tenant-fixture',
    product_user_id: 'product-user-fixture',
    origin_native_role: 'viewer',
  },
  capabilities: [
    'support.kb.read',
    'support.case.create',
    'support.case.view_own',
    'support.case.reply',
    'support.roadmap.read',
  ],
  modules: ['help', 'support', 'roadmap'],
};
