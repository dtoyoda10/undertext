export interface Demo {
  name: string;
  title: string;
  /** Absolute path of the fixture file. */
  file: string;
  /** Provenance line printed before the result, e.g. that the fixture is a reconstruction and its public source. */
  note: string;
}

/** Demos listed in fixtures/demo/index.json, resolved relative to the installed package. */
export function listDemos(): Demo[] {
  throw new Error('not implemented');
}
