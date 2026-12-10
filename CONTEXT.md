# OODA

A backend that keeps a graph of military units, how they are organised, and what they can do. Client applications read it to support Observe, Orient, Decide, Act (OODA) decision-making. The OODA logic itself lives in the clients, not here.

## Language

**Entity**:
Anything in the graph that can have Capabilities. Every Unit is an Entity.

**Unit**:
A military organisation at any echelon, for example a battalion, a brigade or an HQ. A kind of Entity.
_Avoid_: formation, org

**Subordination** (`SUBORDINATE_TO`):
The command relationship from a lower Unit to the Unit directly above it, for example a battalion is SUBORDINATE_TO a brigade, and the brigade is SUBORDINATE_TO an HQ.
_Avoid_: parent/child, reports to

**Capability**:
Something an Entity can do or has, for example a comms system. Each Capability exists once and is shared by every Entity that has it.

**Has capability** (`HAS_CAPABILITY`):
The relationship from an Entity to a Capability it has.

**Data-entry client**:
The frontend that creates and edits the graph, both by hand and by importing CSV files.

**Visualisation client**:
The frontend that only reads the graph to display it. A separate developer owns it.

**Organisational structure**:
The Subordination relationships between Units. For now, this is the only kind of relationship between Entities. Relationships that come from operations may be added much later.

**CSV import**:
Loading a pair of CSV files, one for Entities and one for relationships, into the graph in one operation. Rows that match existing Entities update them, and new rows add them.

## Relationships

- A **Unit** is **SUBORDINATE_TO** another **Unit** (the echelon above it)
- An **Entity** **HAS_CAPABILITY** zero or more **Capabilities**; a **Capability** is shared by many **Entities**

## Example dialogue

> **Dev:** "When someone imports a CSV, do the new Units need a Subordination?"
> **Domain expert:** "Each Unit except the top HQ should be SUBORDINATE_TO exactly one Unit above it."

## Flagged ambiguities

- "Entity" vs "Unit": resolved. Unit is one kind of Entity. Whether other kinds exist is still open.
