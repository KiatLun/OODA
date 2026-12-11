import { ServiceUnavailableException } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import { HealthController } from './health.controller'

function controllerWith(verifyConnectivity: () => Promise<void>) {
  return new HealthController({ neogma: { verifyConnectivity } } as unknown as NeogmaService)
}

describe('HealthController', () => {
  it('reports ok when Neo4j is reachable', async () => {
    await expect(controllerWith(async () => undefined).check()).resolves.toEqual({
      status: 'ok',
      neo4j: 'up',
    })
  })

  it('returns 503 when Neo4j is not reachable', async () => {
    const check = controllerWith(async () => {
      throw new Error('connection refused')
    }).check()
    await expect(check).rejects.toBeInstanceOf(ServiceUnavailableException)
  })
})
