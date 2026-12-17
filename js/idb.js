// Mémorise le fichier vidéo d'un projet (Chrome / Edge) pour le recharger en un clic
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('taktik', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('handles');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function putHandle(key, handle) {
  const d = await db();
  return new Promise((res, rej) => { const tx = d.transaction('handles', 'readwrite'); tx.objectStore('handles').put(handle, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}
export async function getHandle(key) {
  const d = await db();
  return new Promise((res, rej) => { const r = d.transaction('handles').objectStore('handles').get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
