import { Node, NodeEntity, PrimaryKey, Property, Type } from 'neogma/legacy'

export const CAPABILITY_LABEL = 'Capability'
export const CAPABILITY_CATEGORY_LABEL = 'CapabilityCategory'
export const CAPABILITY_ID_PREFIX = 'CAP'
export const BELONGS_TO_CATEGORY = 'BELONGS_TO_CATEGORY'

/** Something an Entity can do or has (see CONTEXT.md). */
@Node({ label: CAPABILITY_LABEL })
export class CapabilityNode extends NodeEntity {
  @PrimaryKey(Type.String())
  capabilityId!: string

  @Property(Type.String({ minLength: 1 }))
  name!: string
}

/** A grouping of Capabilities, identified by its name. */
@Node({ label: CAPABILITY_CATEGORY_LABEL })
export class CapabilityCategoryNode extends NodeEntity {
  @PrimaryKey(Type.String({ minLength: 1 }))
  name!: string
}
