import { Node, NodeEntity, PrimaryKey, Property, Type } from 'neogma/legacy'

export const ENTITY_LABEL = 'Entity'
export const ENTITY_ID_PREFIX = 'ENT'

/** A military organisation at any echelon (see CONTEXT.md). */
@Node({ label: ENTITY_LABEL })
export class EntityNode extends NodeEntity {
  @PrimaryKey(Type.String())
  entityId!: string

  @Property(Type.String({ minLength: 1 }))
  name!: string
}
