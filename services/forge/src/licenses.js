// The free tier is for open source and the public domain only. A repo lists here
// when it declares one of these and its LICENSE file says the same thing.

export const LICENSES = {
  MIT: { name: 'MIT License', kind: 'OSI', test: [/permission is hereby granted, free of charge/i] },
  'Apache-2.0': { name: 'Apache License 2.0', kind: 'OSI', test: [/apache license/i, /version 2\.0/i] },
  'GPL-3.0': { name: 'GNU GPL v3', kind: 'OSI', test: [/gnu general public license/i, /version 3/i] },
  'GPL-2.0': { name: 'GNU GPL v2', kind: 'OSI', test: [/gnu general public license/i, /version 2/i] },
  'AGPL-3.0': { name: 'GNU AGPL v3', kind: 'OSI', test: [/gnu affero general public license/i] },
  'LGPL-3.0': { name: 'GNU LGPL v3', kind: 'OSI', test: [/gnu lesser general public license/i, /version 3/i] },
  'LGPL-2.1': { name: 'GNU LGPL v2.1', kind: 'OSI', test: [/gnu lesser general public license/i, /version 2\.1/i] },
  'MPL-2.0': { name: 'Mozilla Public License 2.0', kind: 'OSI', test: [/mozilla public license,? version 2\.0/i] },
  'BSD-3-Clause': { name: 'BSD 3-Clause', kind: 'OSI', test: [/redistribution and use in source and binary forms/i, /neither the name/i] },
  'BSD-2-Clause': { name: 'BSD 2-Clause', kind: 'OSI', test: [/redistribution and use in source and binary forms/i] },
  ISC: { name: 'ISC License', kind: 'OSI', test: [/permission to use, copy, modify, and\/or distribute this software for any/i] },
  '0BSD': { name: 'BSD Zero Clause', kind: 'OSI', test: [/permission to use, copy, modify, and\/or distribute this software for any/i] },
  Zlib: { name: 'zlib License', kind: 'OSI', test: [/this software is provided 'as-is'/i, /altered source versions must be plainly marked/i] },
  'EPL-2.0': { name: 'Eclipse Public License 2.0', kind: 'OSI', test: [/eclipse public license - v 2\.0/i] },
  Unlicense: { name: 'The Unlicense (public domain)', kind: 'public domain', test: [/free and unencumbered software released into the public domain/i] },
  'CC0-1.0': { name: 'CC0 1.0 (public domain)', kind: 'public domain', test: [/cc0 1\.0 universal/i] },
  'Public-Domain': { name: 'Public domain dedication', kind: 'public domain', test: [/public domain/i] },
};

/** The files a license lives in, in the order we look. */
export const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'COPYING', 'UNLICENSE', 'COPYING.md'];

export const isAllowed = (spdx) => Object.hasOwn(LICENSES, spdx);

/** Does this text read as the declared license? */
export function matches(spdx, text) {
  const l = LICENSES[spdx];
  return Boolean(l && text && l.test.every((re) => re.test(text)));
}

/** Best guess at what a license text is (most specific first), or null. */
export function detect(text) {
  if (!text) return null;
  const order = ['AGPL-3.0', 'LGPL-2.1', 'LGPL-3.0', 'GPL-3.0', 'GPL-2.0', 'Apache-2.0', 'MPL-2.0', 'EPL-2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'MIT', 'ISC', 'Zlib', 'Unlicense', 'CC0-1.0', 'Public-Domain'];
  return order.find((k) => matches(k, text)) ?? null;
}
