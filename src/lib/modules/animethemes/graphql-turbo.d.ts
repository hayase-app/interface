/* eslint-disable */
/* prettier-ignore */
import type { TadaDocumentNode, $tada } from 'gql.tada';
import type { introspection } from './graphql-env.d'

declare module 'gql.tada' {
 interface setupCache {
    /** @gql.tada/hash sha256:b98b7e7c79ea3e39eae99139b9bd193a */
    "\n  query Themes($id: [Int!]) {\n    findAnimeByExternalSite(site: ANILIST, id: $id) {\n      id,\n      animethemes(first: 500) {\n        id,\n        type,\n        song {\n          id,\n          title {\n            romaji\n          },\n          performances(first: 100) {\n            id,\n            artist {\n              id,\n              name {\n                main\n              }\n            }\n          }\n        },\n        animethemeentries(first: 100) {\n          id,\n          episodes,\n          version,\n          videos(first: 100) {\n            nodes {\n              id,\n              link\n            }\n          }\n        }\n      }\n    }\n  }\n":
      TadaDocumentNode<{ findAnimeByExternalSite: { id: number; animethemes: { id: number; type: "OP" | "ED" | "IN"; song: { id: number; title: { romaji: string | null; }; performances: { id: number; artist: { id: number; name: { main: string; }; }; }[]; } | null; animethemeentries: { id: number; episodes: string | null; version: number; videos: { nodes: { id: number; link: string; }[]; }; }[]; }[]; }[]; }, { id?: number[] | null | undefined; }, void>;
  }
}
