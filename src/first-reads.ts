/**
 * What a customer's first page will ask for, so sign-in can ask for it one round trip sooner. The addresses are the
 * ones dashboard-data.ts reads: main.test.tsx checks that none of these is asked for twice.
 */
export function firstReads(hash = window.location.hash): string[] {
  // Plans are not among them. Which ones a page needs for names is known only once the policies are here.
  const both = ['/api/v1/claims?page=0&size=100', '/api/v1/insurers?page=0&size=100']
  const payments = '/api/v1/payments/mine?page=0&size=100'
  if (/^(#\/?)?$/.test(hash)) return ['/api/v1/policies?page=0&size=100', payments, ...both]
  const policy = /^#\/policies\/([\w-]+)$/.exec(hash)
  return policy ? [`/api/v1/policies/${policy[1]}`, ...both] : []
}
