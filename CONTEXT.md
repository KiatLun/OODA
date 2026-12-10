# OODA

A backend that keeps a graph of military units, how they are organised, and what they can do. Client applications read it to support Observe, Orient, Decide, Act (OODA) decision-making. The OODA logic itself lives in the clients, not here.

## Language

**Unit**:
A military organisation at any echelon, for example a battalion, a brigade or an HQ.
_Avoid_: formation, org

**Subordination** (`SUBORDINATE_TO`):
The command relationship from a lower Unit to the Unit directly above it, for example a battalion is SUBORDINATE_TO a brigade, and the brigade is SUBORDINATE_TO an HQ.
_Avoid_: parent/child, reports to

**Capability**:
Something a Unit or other Entity can do or has, for example a comms system.

**Has capability** (`HAS_CAPABILITY`):
The relationship from an Entity to a Capability it has.

**Entity**:
_Open question_: whether this is just another word for Unit, or a wider category that also covers things that are not Units.

**Data-entry client**:
The frontend that creates and edits the graph, both by hand and by importing CSV files.

**Visualisation client**:
The frontend that only reads the graph to display it. A separate developer owns it.

**CSV import**:
Loading a pair of CSV files, one for Entities and one for relationships, into the graph in one operation.

## Relationships

- A **Unit** is **SUBORDINATE_TO** another **Unit** (the echelon above it)
- An **Entity** **HAS_CAPABILITY** one or more **Capabilities**

## Example dialogue

> **Dev:** "When someone imports a CSV, do the new Units need a Subordination?"
> **Domain expert:** "Each Unit except the top HQ should be SUBORDINATE_TO exactly one Unit above it."

## Flagged ambiguities

- "Entity" vs "Unit": still to be settled.
