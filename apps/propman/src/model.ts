import {Fault, isoDate, uuid} from './core.ts'

/**
 * One description of every record the app keeps. The database columns, the
 * validation, the REST routes, the MCP tools and the CLI flags are all read
 * from here, so a field added here appears on every surface at once.
 */
export type Field = {
  type: 'text' | 'int' | 'num' | 'date' | 'uuid' | 'enum'
  desc: string
  values?: readonly string[]
  required?: boolean
  ref?: string        // entity this id points at; must be in the same workspace
  max?: number        // text length, or the largest number
  min?: number
  fixed?: boolean     // set on create, never changed
}
export type Entity = {table: string; one: string; label: string; fields: Record<string, Field>; order: string}

export const USES = ['residential', 'commercial', 'mixed', 'industrial', 'land'] as const
export const KINDS = ['house', 'apartment', 'condo', 'townhouse', 'room', 'land', 'commercial', 'parking', 'storage', 'other'] as const

const money = (desc: string, required = false): Field => ({type: 'num', desc, min: 0, max: 1e10, required})

export const entities: Record<string, Entity> = {
  properties: {
    table: 'pm_properties', one: 'property', label: 'a property (a building or a parcel)', order: 'name',
    fields: {
      name: {type: 'text', desc: 'What you call it, e.g. "Pine Dr house"', required: true, max: 120},
      use: {type: 'enum', values: USES, desc: 'residential, commercial, mixed, industrial or land (default residential)'},
      kind: {type: 'enum', values: KINDS, desc: 'house, apartment, condo, townhouse, land, commercial, ... (default house)'},
      address: {type: 'text', desc: 'Street address', max: 200},
      city: {type: 'text', desc: 'City', max: 80},
      region: {type: 'text', desc: 'State or province, e.g. CA', max: 40},
      postal_code: {type: 'text', desc: 'ZIP or postal code', max: 16},
      country: {type: 'text', desc: 'Two-letter country code (default US)', max: 2},
      lat: {type: 'num', desc: 'Latitude. Looked up from the address for US properties when left out', min: -90, max: 90},
      lon: {type: 'num', desc: 'Longitude', min: -180, max: 180},
      year_built: {type: 'int', desc: 'Year built', min: 1500, max: 2200},
      purchase_price: money('What you paid for it'),
      purchase_date: {type: 'date', desc: 'When you bought it'},
      notes: {type: 'text', desc: 'Free notes', max: 4000},
    },
  },
  units: {
    table: 'pm_units', one: 'unit', label: 'a rentable unit in a property (a whole house is one unit; a suite or a floor in a commercial building is one unit)', order: 'label',
    fields: {
      property_id: {type: 'uuid', ref: 'properties', desc: 'The property it is in', required: true, fixed: true},
      label: {type: 'text', desc: 'Unit name, e.g. "Unit 2", "Suite 300" or "Main house"', required: true, max: 80},
      bedrooms: {type: 'int', desc: 'Bedrooms; 0 is a studio', min: 0, max: 99},
      bathrooms: {type: 'num', desc: 'Bathrooms; 1.5 for a half bath', min: 0, max: 99},
      floor_area: {type: 'num', desc: 'Internal area in square feet', min: 0, max: 1e8},
      market_rent: money('The monthly rent you would ask for it'),
      status: {type: 'enum', values: ['vacant', 'occupied', 'offline'], desc: 'vacant, occupied or offline (set for you when a lease starts or ends)'},
      notes: {type: 'text', desc: 'Free notes', max: 4000},
    },
  },
  tenants: {
    table: 'pm_tenants', one: 'tenant', label: 'a tenant (a person, or a company for a commercial lease)', order: 'name',
    fields: {
      name: {type: 'text', desc: 'Name of the person or contact', required: true, max: 120},
      company: {type: 'text', desc: 'Company, for a commercial tenant', max: 120},
      email: {type: 'text', desc: 'Email', max: 200},
      phone: {type: 'text', desc: 'Phone', max: 40},
      notes: {type: 'text', desc: 'Free notes', max: 4000},
    },
  },
  leases: {
    table: 'pm_leases', one: 'lease', label: 'a lease of one unit to one tenant', order: 'start_date DESC',
    fields: {
      unit_id: {type: 'uuid', ref: 'units', desc: 'The unit let', required: true, fixed: true},
      tenant_id: {type: 'uuid', ref: 'tenants', desc: 'The tenant', required: true, fixed: true},
      start_date: {type: 'date', desc: 'First day of the lease', required: true},
      end_date: {type: 'date', desc: 'Last day; leave out for month to month'},
      rent: money('Rent per month', true),
      deposit: money('Security deposit held'),
      due_day: {type: 'int', desc: 'Day of the month rent is due (1 to 28, default 1)', min: 1, max: 28},
      lease_type: {type: 'enum', values: ['residential', 'gross', 'modified-gross', 'nnn', 'percentage'], desc: 'residential, or for commercial: gross, modified-gross, nnn (triple net), percentage'},
      status: {type: 'enum', values: ['active', 'ended'], desc: 'active or ended (use end_lease to end one)'},
      notes: {type: 'text', desc: 'Free notes', max: 4000},
    },
  },
  tickets: {
    table: 'pm_tickets', one: 'ticket', label: 'a maintenance ticket', order: 'created_at DESC',
    fields: {
      property_id: {type: 'uuid', ref: 'properties', desc: 'The property', required: true, fixed: true},
      unit_id: {type: 'uuid', ref: 'units', desc: 'The unit, when it is about one'},
      title: {type: 'text', desc: 'What is wrong, in a line', required: true, max: 160},
      detail: {type: 'text', desc: 'Details', max: 4000},
      priority: {type: 'enum', values: ['low', 'normal', 'urgent'], desc: 'low, normal or urgent (default normal)'},
      status: {type: 'enum', values: ['open', 'in_progress', 'done'], desc: 'open, in_progress or done'},
      vendor: {type: 'text', desc: 'Who is doing the work', max: 120},
      cost: money('What the repair cost'),
    },
  },
}

/** Check and normalise the fields of one record. `partial` is an update: nothing is required. */
export function clean(name: string, input: Record<string, unknown>, partial = false) {
  const e = entities[name]
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Fault(400, 'Send an object of fields.')
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(input)) if (!(k in e.fields)) throw new Fault(400, `Unknown field "${k}" for ${e.one}. Fields: ${Object.keys(e.fields).join(', ')}.`)
  for (const [k, f] of Object.entries(e.fields)) {
    let v = input[k]
    if (typeof v === 'string') v = v.trim()
    if (v === undefined || v === '' || (v === null && !partial)) {
      if (f.required && !partial) throw new Fault(400, `${e.one} needs ${k}: ${f.desc}.`)
      continue
    }
    if (partial && f.fixed) throw new Fault(400, `${k} cannot be changed after the ${e.one} is created.`)
    if (v === null) { if (f.required) throw new Fault(400, `${k} cannot be cleared.`); out[k] = null; continue }
    out[k] = value(k, f, v)
  }
  return out
}

function value(k: string, f: Field, v: unknown) {
  switch (f.type) {
    case 'text':
      if (typeof v !== 'string') throw new Fault(400, `${k} must be text.`)
      if (v.length > (f.max ?? 400)) throw new Fault(400, `${k} is longer than ${f.max ?? 400} characters.`)
      return v
    case 'enum':
      if (typeof v !== 'string' || !f.values!.includes(v)) throw new Fault(400, `${k} must be one of: ${f.values!.join(', ')}.`)
      return v
    case 'date': return isoDate(v, k)
    case 'uuid': return uuid(v, k)
    case 'int': case 'num': {
      const n = typeof v === 'string' && v !== '' ? Number(v) : v
      if (typeof n !== 'number' || !Number.isFinite(n) || (f.type === 'int' && !Number.isInteger(n))) throw new Fault(400, `${k} must be a ${f.type === 'int' ? 'whole number' : 'number'}.`)
      if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) throw new Fault(400, `${k} must be between ${f.min} and ${f.max}.`)
      return n
    }
  }
}

/** JSON Schema for one entity's fields, for MCP tool definitions and the CLI. */
export function schemaOf(name: string, partial = false) {
  const e = entities[name], properties: Record<string, unknown> = {}
  for (const [k, f] of Object.entries(e.fields)) {
    if (partial && f.fixed) continue
    properties[k] = {
      type: f.type === 'int' ? 'integer' : f.type === 'num' ? 'number' : 'string',
      description: f.desc + (f.type === 'date' ? ' (YYYY-MM-DD)' : ''),
      ...(f.values ? {enum: [...f.values]} : {}),
    }
  }
  return {properties, required: partial ? [] : Object.entries(e.fields).filter(([, f]) => f.required).map(([k]) => k)}
}
