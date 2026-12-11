import { Injectable, NotFoundException } from '@nestjs/common'
import { Capability, CapabilityCategory } from '../capabilities/capability'
import { EntityCapabilityRepository, LinkOutcome } from './entity-capability.repository'

@Injectable()
export class EntityCapabilitiesService {
  constructor(private readonly repository: EntityCapabilityRepository) {}

  /** Adds the Capability (no-op if already there) and returns the Entity's Capabilities. */
  async add(entityId: string, capabilityId: string): Promise<Capability[]> {
    const { outcome, capabilities } = await this.repository.add(entityId, capabilityId)
    assertFound(outcome, entityId, capabilityId)
    return capabilities
  }

  async remove(entityId: string, capabilityId: string): Promise<void> {
    assertFound(await this.repository.remove(entityId, capabilityId), entityId, capabilityId)
  }

  async capabilitiesOf(entityId: string): Promise<Capability[]> {
    const capabilities = await this.repository.capabilitiesOf(entityId)
    if (!capabilities) throw entityNotFound(entityId)
    return capabilities
  }

  async categoriesOf(entityId: string): Promise<CapabilityCategory[]> {
    const categories = await this.repository.categoriesOf(entityId)
    if (!categories) throw entityNotFound(entityId)
    return categories
  }
}

function entityNotFound(entityId: string): NotFoundException {
  return new NotFoundException(`Entity ${entityId} not found`)
}

function assertFound(outcome: LinkOutcome, entityId: string, capabilityId: string): void {
  if (outcome === 'entity-not-found') throw entityNotFound(entityId)
  if (outcome === 'capability-not-found') {
    throw new NotFoundException(`Capability ${capabilityId} not found`)
  }
}
