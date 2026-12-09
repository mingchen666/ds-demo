const files = new Map()
const reads = new Map()

export const setImageFile = (id, file) => files.set(id, file)
export const resetImageFiles = () => {
  files.clear()
  reads.clear()
}
export const getImageFileReadCount = (id) => reads.get(id) ?? 0
export const loadFile = async (id) => {
  reads.set(id, (reads.get(id) ?? 0) + 1)
  return files.get(id)
}
