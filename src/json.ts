import type {TokenSet, UserinfoResponse} from 'openid-client'

export type BasicType = string | number | boolean

export type BasicTypeArray = BasicType[]

export type JsonPropType = BasicType | Date | Json | JsonArray | null

export type OpenIdType = TokenSet | UserinfoResponse

export type Json = {[key: string]: JsonPropType | OpenIdType | undefined}

export type JsonArray = Array<JsonPropType | OpenIdType | undefined>
