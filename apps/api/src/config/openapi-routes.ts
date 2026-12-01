type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Route = [HttpMethod, string, string, string, boolean?, boolean?];

// This catalog is intentionally separate from Express registration. It documents the
// existing surface without importing or changing controllers, middleware, or schemas.
// Payloads remain open objects where the endpoint's Zod schema is the source of truth.
const routes: Route[] = [
  ['get','/health','Health','API health check',true], ['get','/health/db','Health','Database health check',true],
  ['post','/api/auth/register','Auth','Register an organization'], ['post','/api/auth/organizations/{organizationId}/credentials/retry','Auth','Retry organization credentials'], ['post','/api/auth/join','Auth','Join an organization',true], ['post','/api/auth/login','Auth','Log in and set HTTP-only cookies',true], ['post','/api/auth/phone/send-otp','Auth','Send phone verification OTP',true], ['post','/api/auth/phone/verify-otp','Auth','Verify phone OTP',true], ['post','/api/auth/refresh','Auth','Refresh the access token cookie',true], ['post','/api/auth/refresh/logout','Auth','Log out and clear cookies',true], ['get','/api/auth/me','Auth','Get the current user'], ['post','/api/auth/change-password','Auth','Change the current password'], ['post','/api/auth/forgot-password','Auth','Request password reset',true], ['post','/api/auth/verify-reset-otp','Auth','Verify password reset OTP',true], ['post','/api/auth/reset-password','Auth','Complete password reset',true],
  ['post','/api/members/generateInviteCode','Members','Generate an organization invite code'], ['get','/api/members','Members','List active members'], ['get','/api/members/requests','Members','List pending membership requests'], ['post','/api/members/requests/{membershipId}','Members','Handle a membership request'], ['patch','/api/members/{membershipId}/role','Members','Update a member role'], ['delete','/api/members/{membershipId}','Members','Remove a member'],
  ['get','/api/network','Network','List network connections'], ['post','/api/network/initiate','Network','Initiate a network connection'], ['get','/api/network/requests','Network','List pending network requests'], ['get','/api/network/distributors','Network','List distributors'], ['get','/api/network/partners','Network','List partners'], ['post','/api/network/{connectionId}/accept','Network','Accept a network connection'], ['delete','/api/network/{connectionId}','Network','Delete a network connection'],
  ['get','/api/agreements','Agreements','List agreements'], ['get','/api/agreements/child/{childOrgId}','Agreements','List agreements for a child organization'], ['post','/api/agreements/create','Agreements','Create an agreement'], ['patch','/api/agreements/{agreementId}/approve','Agreements','Approve an agreement'], ['patch','/api/agreements/{agreementId}/update','Agreements','Update an agreement'], ['delete','/api/agreements/{agreementId}/terminate','Agreements','Terminate an agreement'],
  ['post','/api/kiosks/batch','Kiosks','Create a kiosk batch'], ['get','/api/kiosks','Kiosks','List visible kiosks; supports organizationId and location filters'], ['get','/api/kiosks/summary','Kiosks','Get kiosk inventory summary'], ['post','/api/kiosks/deactivate','Kiosks','Deactivate kiosks'], ['get','/api/kiosks/{id}','Kiosks','Get kiosk details'],
  ['get','/api/workflows','Workflows','Get workflow readiness'], ['get','/api/analytics/summary','Analytics','Get analytics summary'], ['get','/api/notifications/stream','Notifications','Open the notification event stream'], ['get','/api/geo/pincode/{pincode}','Geo','Look up a PIN code location',true],
  ['get','/api/internal/kiosks/unpaired','Internal APIs','List unpaired kiosks',true], ['post','/api/internal/kiosks/{machineCode}/pair','Internal APIs','Pair a kiosk device',false,true], ['post','/api/internal/kiosks/{machineCode}/{hardwareUUID}/unpair','Internal APIs','Unpair a kiosk device',false,true],
  ['get','/api/orders','Orders','List orders and order requests'], ['get','/api/orders/request-models','Orders','Get request model availability'], ['get','/api/orders/{orderId}','Orders','Get order details'], ['post','/api/orders/create','Orders','Create an order'], ['patch','/api/orders/{orderId}/pricing','Orders','Update order pricing'], ['patch','/api/orders/{orderId}/approve','Orders','Approve an order'], ['post','/api/orders/{orderId}/payment/cash-request','Orders','Request cash payment'], ['patch','/api/orders/{orderId}/reject','Orders','Reject an order'], ['patch','/api/orders/{orderId}/paid','Orders','Mark an order paid'], ['patch','/api/orders/{orderId}/dispatch','Orders','Dispatch an order'], ['patch','/api/orders/{orderId}/deliver','Orders','Deliver an order'], ['post','/api/orders/{orderId}/invoice/retry','Orders','Retry order invoice generation'],
  ['get','/api/revenue/machine-wise','Revenue','Get machine-wise revenue'], ['get','/api/revenue/splits','Revenue','Get revenue splits'], ['get','/api/revenue/series','Revenue','Get revenue series'], ['get','/api/revenue/payments','Revenue','Get the Mothership payments feed'], ['post','/api/revenue/payments/sync','Revenue','Synchronize Mothership payments'], ['get','/api/revenue/deduction-rates','Revenue','Get deduction rates'], ['patch','/api/revenue/deduction-rates','Revenue','Update deduction rates'],
  ['post','/api/ip/register','IP Parties','Register an IP party'], ['get','/api/ip/parties','IP Parties','List IP parties'], ['get','/api/ip/revenue/daily','IP Revenue','Get the current IP party daily revenue'], ['get','/api/ip/{ipOrgId}/revenue/daily','IP Revenue','Get daily revenue for an IP party'], ['patch','/api/ip/{ipOrgId}/percentage','IP Revenue','Change an IP royalty percentage'],
  ['get','/api/ip/games/my-games','IP Games','List the current IP party games'], ['get','/api/ip/games','IP Games','List IP games'], ['post','/api/ip/games','IP Games','Create an IP game'], ['get','/api/ip/games/{gameId}','IP Games','Get an IP game'], ['post','/api/ip/games/{gameId}/kiosks','IP Games','Assign kiosks to an IP game'], ['get','/api/ip/games/{gameId}/kiosks','IP Games','List kiosks assigned to an IP game'], ['delete','/api/ip/games/{gameId}/kiosks','IP Games','Remove kiosks from an IP game'], ['get','/api/ip/kiosks/{kioskId}/games','IP Games','List games for a kiosk'],
  ['get','/api/ip/revenue/daily','IP Revenue','Get IP daily revenue'], ['get','/api/ip/revenue/{ipOrgId}/daily','IP Revenue','Get daily revenue for an IP organization'], ['post','/api/ip/revenue/daily/aggregate','IP Revenue','Aggregate IP daily revenue'],
  ['get','/api/ip/settlements','IP Settlements','List IP settlements'], ['get','/api/ip/settlements/company/{ipOrgId}','IP Settlements','List company settlements for an IP party'], ['get','/api/ip/settlements/{id}','IP Settlements','Get an IP settlement'], ['get','/api/ip/settlements/{id}/download','IP Settlements','Download an IP settlement PDF'], ['post','/api/ip/settlements/trigger','IP Settlements','Trigger monthly settlements'],
  ['get','/api/admin/gateways','Admin Gateways','List payment gateways'], ['post','/api/admin/gateways','Admin Gateways','Create or update a payment gateway'], ['post','/api/admin/gateways/reorder','Admin Gateways','Reorder payment gateways'], ['post','/api/admin/gateways/toggle','Admin Gateways','Toggle a payment gateway'], ['delete','/api/admin/gateways','Admin Gateways','Remove a payment gateway'],
  ['get','/api/ads/config','Ads','Get ads configuration'], ['get','/api/ads','Ads','List advertisements'], ['post','/api/ads/upload-chunk','Ads','Upload an advertisement chunk'], ['post','/api/ads','Ads','Create an advertisement'], ['post','/api/ads/{id}/update','Ads','Update an advertisement'], ['put','/api/ads/{id}','Ads','Replace an advertisement'], ['patch','/api/ads/{id}','Ads','Update an advertisement'], ['post','/api/ads/{id}/assign','Ads','Assign an advertisement'], ['post','/api/ads/{id}/delete','Ads','Delete an advertisement'], ['delete','/api/ads/{id}','Ads','Delete an advertisement'], ['get','/api/ads/files/{filename}','Ads','Download an advertisement file'],
  ['get','/api/v1/ads/config','Ads','Get ads configuration (versioned alias)'], ['get','/api/v1/ads','Ads','List advertisements (versioned alias)'],
  ['get','/api/banner-ads/config','Banner Ads','Get banner ads configuration'], ['post','/api/banner-ads/upload-chunk','Banner Ads','Upload a banner ad chunk'], ['post','/api/banner-ads','Banner Ads','Create a banner ad'], ['get','/api/banner-ads','Banner Ads','List banner ads'], ['post','/api/banner-ads/{id}/update','Banner Ads','Update a banner ad'], ['put','/api/banner-ads/{id}','Banner Ads','Replace a banner ad'], ['patch','/api/banner-ads/{id}','Banner Ads','Update a banner ad'], ['post','/api/banner-ads/{id}/delete','Banner Ads','Delete a banner ad'], ['delete','/api/banner-ads/{id}','Banner Ads','Delete a banner ad'], ['get','/api/banner-ads/files/{filename}','Banner Ads','Download a banner ad file'],
  ['get','/api/v1/banner-ads/config','Banner Ads','Get banner ads configuration (versioned alias)'], ['get','/api/v1/banner-ads','Banner Ads','List banner ads (versioned alias)'],
  ['get','/api/devices/price-requests','Devices','List device price requests'], ['patch','/api/devices/price-requests/{requestId}/approve','Devices','Approve a device price request'], ['patch','/api/devices/price-requests/{requestId}/reject','Devices','Reject a device price request'], ['get','/api/devices','Devices','List the Mothership device fleet'], ['get','/api/devices/{deviceId}/prices','Devices','Get prices for a device'], ['delete','/api/devices/{deviceId}/games/{gameId}/scheduled','Devices','Cancel a scheduled device game price'], ['post','/api/devices/prices/reset-all','Devices','Reset all device prices'], ['post','/api/devices/{deviceId}/prices/reset','Devices','Reset prices for a device'], ['delete','/api/devices/{deviceId}/prices/reset','Devices','Reset prices for a device'], ['delete','/api/devices/{deviceId}/prices','Devices','Reset prices for a device'], ['post','/api/devices/{deviceId}/games/{gameId}/price','Devices','Update a device game price'],
  ['get','/api/v1/devices','Devices','List the Mothership device fleet (versioned alias)'], ['get','/api/v1/devices/{deviceId}/prices','Devices','Get prices for a device (versioned alias)'], ['delete','/api/v1/devices/{deviceId}/games/{gameId}/scheduled','Devices','Cancel a scheduled price (versioned alias)'], ['post','/api/v1/devices/prices/reset-all','Devices','Reset all device prices (versioned alias)'], ['post','/api/v1/devices/{deviceId}/prices/reset','Devices','Reset device prices (versioned alias)'], ['delete','/api/v1/devices/{deviceId}/prices/reset','Devices','Reset device prices (versioned alias)'], ['delete','/api/v1/devices/{deviceId}/prices','Devices','Reset device prices (versioned alias)'], ['post','/api/v1/devices/{deviceId}/games/{gameId}/price','Devices','Update a device game price (versioned alias)'],
  ['get','/api/reports/machine-activity','Reports','Get machine activity'], ['get','/api/audit-logs','Audit Logs','List audit logs'],
];

const parameterNames = (path: string) => [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!);
const commonQuery = (path: string) => path.includes('/kiosks') ? [{ name: 'organizationId', in: 'query', required: false, schema: { type: 'string' } }, { name: 'location', in: 'query', required: false, schema: { type: 'string' }, description: 'Partial, case-insensitive location match.' }] : [];

export function buildDocumentedPaths() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, path, tag, summary, publicRoute = false, internal = false] of routes) {
    const parameters = parameterNames(path).map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
    const operation: Record<string, unknown> = {
      tags: [tag], summary, description: internal ? 'Backend-only server-to-server endpoint.' : 'This operation is documented from the existing Express route and preserves the endpoint’s current request and response contract.',
      parameters: [...parameters, ...commonQuery(path)],
      responses: { '200': { description: 'Successful response.' }, '400': { description: 'Invalid request.' }, '401': { description: 'Authentication required.' }, '403': { description: 'Insufficient organization or role access.' }, '404': { description: 'Resource not found.' }, '500': { description: 'Unexpected server error.' } },
    };
    if (!publicRoute && !internal) operation.security = [{ cookieAuth: [] }];
    if (internal) operation.security = [{ internalApiKey: [] }];
    if (['post','put','patch'].includes(method)) operation.requestBody = { required: false, content: { 'application/json': { schema: { type: 'object', additionalProperties: true }, examples: { request: { summary: 'Endpoint-specific payload', value: {} } } }, 'multipart/form-data': { schema: { type: 'object', additionalProperties: true } } } };
    if (method === 'patch' && path === '/api/orders/{orderId}/deliver') {
      operation.description = 'Transfers the dispatched kiosks to the receiving organization. Submit the delivery location; the backend automatically copies the receiving organization’s stored pincode onto every kiosk in the transaction.';
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['location'],
              properties: {
                location: { type: 'string', minLength: 3, maxLength: 200, example: 'Borivali West' },
              },
            },
            example: { location: 'Borivali West' },
          },
        },
      };
    }
    paths[path] ??= {};
    paths[path][method] = operation;
  }
  for (const prefix of ['/api/ads', '/api/banner-ads']) {
    const versioned = `/api/v1${prefix.slice('/api'.length)}`;
    for (const [path, operations] of Object.entries(paths)) {
      if (path.startsWith(`${prefix}/`) || path === prefix) {
        const aliasPath = `${versioned}${path.slice(prefix.length)}`;
        paths[aliasPath] = structuredClone(operations);
      }
    }
  }
  return paths;
}
