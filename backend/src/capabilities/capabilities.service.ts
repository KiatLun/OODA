import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { Capability, CapabilityCategory } from './capability'
import { CapabilityChanges, CapabilityRepository, NewCapability } from './capability.repository'

@Injectable()
export class CapabilitiesService {
  constructor(private readonly repository: CapabilityRepository) {}

  create(capability: NewCapability): Promise<Capability> {
    return this.repository.create(capability)
  }

  findAll(): Promise<Capability[]> {
    return this.repository.findAll()
  }

  async findById(capabilityId: string): Promise<Capability> {
    return orNotFound(capabilityId, await this.repository.findById(capabilityId))
  }

  async update(capabilityId: string, changes: CapabilityChanges): Promise<Capability> {
    if (changes.name === undefined && changes.category === undefined) {
      throw new BadRequestException('Provide a name, a category, or both')
    }
    return orNotFound(capabilityId, await this.repository.update(capabilityId, changes))
  }

  async delete(capabilityId: string): Promise<void> {
    if (!(await this.repository.delete(capabilityId))) throw notFound(capabilityId)
  }

  findAllCategories(): Promise<CapabilityCategory[]> {
    return this.repository.findAllCategories()
  }
}

function notFound(capabilityId: string): NotFoundException {
  return new NotFoundException(`Capability ${capabilityId} not found`)
}

function orNotFound(capabilityId: string, capability: Capability | null): Capability {
  if (!capability) throw notFound(capabilityId)
  return capability
}
