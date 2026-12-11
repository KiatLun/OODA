import { Node, NodeEntity, PrimaryKey, Property, Type } from 'neogma/legacy'

export const CAPABILITY_LABEL = 'Capability'
export const CAPABILITY_CATEGORY_LABEL = 'CapabilityCategory'
export const CAPABILITY_ID_PREFIX = 'CAP'
export const CAPABILITY_NAME_MAX_LENGTH = 200
export const CATEGORY_NAME_MAX_LENGTH = 100
export const BELONGS_TO_CATEGORY = 'BELONGS_TO_CATEGORY'
/** From an Entity to a shared Capability it has. */
export const HAS_CAPABILITY = 'HAS_CAPABILITY'

/** Something an Entity can do or has (see CONTEXT.md). */
@Node({ label: CAPABILITY_LABEL })
export class CapabilityNode extends NodeEntity {
  @PrimaryKey(Type.String())
  capabilityId!: string

  @Property(Type.String({ minLength: 1 }))
  name!: string
}

/**
 * A grouping of Capabilities. Identified by `nameKey`, its name lower-cased
 * with spaces collapsed; `name` keeps the spelling it was first created with.
 */
@Node({ label: CAPABILITY_CATEGORY_LABEL })
export class CapabilityCategoryNode extends NodeEntity {
  @PrimaryKey(Type.String({ minLength: 1 }))
  nameKey!: string

  @Property(Type.String({ minLength: 1 }))
  name!: string
}
