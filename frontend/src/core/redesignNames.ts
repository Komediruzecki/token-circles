/**
 * The redesign gate's two names (core/redesignGate.ts): the stored choice's key, and the mark it
 * sets on `<html>`. In a module of their own because the build's head script (src/redesignHead.ts)
 * writes them too, and it runs in Node, where the gate's module cannot load: that module reads
 * `import.meta.env` as it loads (REDESIGN_CAN_OPEN), and only the app has it.
 */
export const REDESIGN_STORAGE_KEY = 'tc_redesign'
export const REDESIGN_ATTRIBUTE = 'data-redesign'
