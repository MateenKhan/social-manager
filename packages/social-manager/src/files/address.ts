/** Lets go of an address the browser made for a file held in memory. Any other address is left alone. */
export function freeAddress(address: string | null): void {
  if (address?.startsWith('blob:')) URL.revokeObjectURL(address);
}
