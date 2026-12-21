type Listener = () => void;

const listeners = new Set<Listener>();

/**
 * Tells open screens that data changed outside them, e.g. bank SMS moved into the inbox in the background.
 * Screens using useFocusData reload when this fires.
 */
export function notifyDataChanged() {
  for (const listener of listeners) listener();
}

export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
