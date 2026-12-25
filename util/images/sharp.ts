import sharp from "sharp";

// The server handles one photo at a time and never sees the same one twice, so
// libvips' operation cache only holds memory, and its default thread pool (one
// per core) multiplies each decode's working set. Both off: an upload costs a
// little more time and the unit stays well under its MemoryHigh.
sharp.cache(false);
sharp.concurrency(1);

export default sharp;
