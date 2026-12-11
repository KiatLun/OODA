import { Node, NodeEntity, PrimaryKey, Property, Type } from 'neogma/legacy'

export const ENTITY_LABEL = 'Entity'
export const ENTITY_ID_PREFIX = 'ENT'
export const ENTITY_NAME_MAX_LENGTH = 200
/** From an Entity to the Entity directly above it (Subordination). */
export const SUBORDINATE_TO = 'SUBORDINATE_TO'

/** A military organisation at any echelon (see CONTEXT.md). */
@Node({ label: ENTITY_LABEL })
export class EntityNode extends NodeEntity {
  @PrimaryKey(Type.String())
  entityId!: string

  @Property(Type.String({ minLength: 1 }))
  name!: string
}
