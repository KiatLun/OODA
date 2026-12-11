# OODA

A backend that keeps a graph of military units, how they are organised, and what they can do. Client applications read it to support Observe, Orient, Decide, Act (OODA) decision-making. The OODA logic itself lives in the clients, not here.

## Language

**Entity**:
A military organisation at any echelon, for example Army HQ, a division, a brigade, a battalion or a specialist unit such as a Signals Unit. Identified by an Entity ID such as `ENT-001` and has a name. Entities are not classified by echelon yet.
_Avoid_: Unit (as a type name), node, formation

**Subordination** (`SUBORDINATE_TO`):
The command relationship from an Entity to the Entity directly above it, for example 11th Brigade is SUBORDINATE_TO 1st Division, and 1st Division is SUBORDINATE_TO Army HQ. An Entity has at most one superior.
_Avoid_: parent/child, reports to

**Capability**:
Something an Entity can do or has, for example Radio or Inventory Management. Identified by a Capability ID such as `CAP-001`, and has a name. Belongs to one Capability Category. Each Capability exists once and is shared by every Entity that has it. Moving a Capability to another category replaces its old one.

**Capability Category**:
A grouping of Capabilities, for example Transmission, Communication Service or Logistics. Each category exists once and is shared by its Capabilities. Category names are compared ignoring case and extra spaces, so "transmission" and "Transmission" are the same category; it keeps the spelling it was first created with. A category exists only while at least one Capability belongs to it.

**Has capability** (`HAS_CAPABILITY`):
The relationship from an Entity to a Capability it has.

**Entity's Capability Categories**:
The categories of the Capabilities an Entity has. Always worked out from the Entity's Capabilities, never recorded separately.

**Data-entry client**:
The frontend that creates and edits the graph, both by hand and by importing CSV files.

**Visualisation client**:
The frontend that only reads the graph to display it. A separate developer owns it.

**Organisational structure**:
The Subordination relationships between Entities. For now, this is the only kind of relationship between Entities. Relationships that come from operations may be added much later.

**CSV import**:
Loading CSV files of Entities, Capabilities, relationships between Entities, and Entity-Capability links into the graph. An import only adds and updates: rows that match by ID update what exists, new rows are added, and nothing missing from the files is deleted. The one exception is a new superior, which replaces the Entity's old Subordination (moving the Entity). Small, one-off changes, including every delete, go through normal create, read, update and delete operations instead.

## Relationships

- A **Capability** **BELONGS_TO_CATEGORY** exactly one **Capability Category**

- An **Entity** is **SUBORDINATE_TO** at most one other **Entity** (the echelon above it)
- An **Entity** **HAS_CAPABILITY** zero or more **Capabilities**; a **Capability** is shared by many **Entities**

## Example dialogue

> **Dev:** "The new relationships file says 11th Brigade is SUBORDINATE_TO 2nd Division. What happens to its link to 1st Division?"
> **Domain expert:** "It's replaced. An Entity only has one superior."

## Flagged ambiguities

- "Entity" vs "Unit": resolved. Everything is an Entity; "Unit" is not a type, just a word that appears in some names.
