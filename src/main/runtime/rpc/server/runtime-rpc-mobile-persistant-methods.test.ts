import { describe, expect, it } from 'vitest'
import { MOBILE_RPC_METHOD_ROUTES } from './runtime-rpc-mobile-method-routing'
import { MOBILE_PERSISTANT_METHODS } from './runtime-rpc-mobile-persistant-methods'

describe('mobile Persistant management RPC routing', () => {
  it('routes every Work and Knowledge method to the execution host', () => {
    for (const method of MOBILE_PERSISTANT_METHODS) {
      expect(MOBILE_RPC_METHOD_ROUTES.get(method)).toBe('execution-host')
    }
  })
})
