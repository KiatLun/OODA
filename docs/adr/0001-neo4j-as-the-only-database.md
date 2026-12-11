# Neo4j is the only database

The project started from a template built on Postgres and TypeORM. We replaced it with Neo4j Community, accessed through Neogma v2 and `@neogma/nest`. The core data is a graph of Units, their Subordination chain and their Capabilities, and the visualisation client reads it as a graph. Neo4j stores and queries that shape directly. In Postgres, hierarchy walks would need recursive SQL.

## Considered options

- **Postgres + TypeORM (the template's default)**: rejected, because the data is mostly relationships and traversals.
- **Postgres and Neo4j side by side**: rejected, because nothing needs a relational store, and two stores would have to be kept in sync.

## Consequences

- Standard node and relationship CRUD goes through Neogma models. Complex or dynamic traversals go through Neogma's QueryRunner with raw Cypher.
- Moving back to a relational database later would mean rewriting the repository layer and every Cypher query.
