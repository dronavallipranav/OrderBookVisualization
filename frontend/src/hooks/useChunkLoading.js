import { useRef } from "react";
import axios from "axios";
import { API_BASE, CHUNK_SIZE, MAX_CACHED_CHUNKS } from "../utils/constants";

export function useChunkLoading(setSnapshots, setTotalSnapshots) {
  const loadedChunksRef = useRef(new Set());
  const loadingChunksRef = useRef(new Set());

  const getChunkNumber = (index) => Math.floor(index / CHUNK_SIZE);
  const getChunkStart = (chunkNum) => chunkNum * CHUNK_SIZE;

  //get chunk of data from backend
  const loadChunk = async (chunkNum) => {
    const chunkId = chunkNum;
    if (
      loadedChunksRef.current.has(chunkId) ||
      loadingChunksRef.current.has(chunkId)
    ) {
      return;
    }

    const start = getChunkStart(chunkNum);
    const limit = CHUNK_SIZE;

    loadingChunksRef.current.add(chunkId);

    try {
      const response = await axios.get(`${API_BASE}/snapshots`, {
        params: { start, limit },
      });

      if (response.data.snapshots && response.data.snapshots.length > 0) {
        if (response.data.totalSnapshots) {
          setTotalSnapshots(response.data.totalSnapshots);
        }

        setSnapshots((prev) => {
          const newSnapshots = [...prev];
          const neededLength = start + response.data.snapshots.length;
          if (newSnapshots.length < neededLength) {
            newSnapshots.length = neededLength;
          }
          for (let i = 0; i < response.data.snapshots.length; i++) {
            newSnapshots[start + i] = response.data.snapshots[i];
          }
          return newSnapshots;
        });

        loadedChunksRef.current.add(chunkId);
      }
    } catch (error) {
      console.error("Error loading chunk:", error);
    } finally {
      loadingChunksRef.current.delete(chunkId);
    }
  };

  //nonlocal chunks removed
  const evictDistantChunks = (currentChunk) => {
    const loadedChunks = Array.from(loadedChunksRef.current)
      .map(Number)
      .sort((a, b) => a - b);

    if (loadedChunks.length <= MAX_CACHED_CHUNKS) {
      return;
    }

    const chunksToKeep = new Set();
    const sortedByDistance = loadedChunks
      .map((chunk) => ({ chunk, distance: Math.abs(chunk - currentChunk) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_CACHED_CHUNKS)
      .map((item) => item.chunk);

    sortedByDistance.forEach((chunk) => chunksToKeep.add(chunk));

    const chunksToEvict = loadedChunks.filter(
      (chunk) => !chunksToKeep.has(chunk)
    );

    if (chunksToEvict.length > 0) {
      setSnapshots((prev) => {
        const newSnapshots = [...prev];
        chunksToEvict.forEach((chunkNum) => {
          const chunkStart = getChunkStart(chunkNum);
          const chunkEnd = chunkStart + CHUNK_SIZE;
          for (
            let i = chunkStart;
            i < chunkEnd && i < newSnapshots.length;
            i++
          ) {
            newSnapshots[i] = null;
          }
          loadedChunksRef.current.delete(chunkNum);
        });
        return newSnapshots;
      });
    }
  };

  //load chunks locally around the target index
  const loadChunksAround = async (targetIndex) => {
    const targetChunk = getChunkNumber(targetIndex);
    const chunksToLoad = [];

    for (let i = -2; i <= 2; i++) {
      const chunkNum = targetChunk + i;
      if (chunkNum >= 0 && !loadedChunksRef.current.has(chunkNum)) {
        chunksToLoad.push(chunkNum);
      }
    }

    await Promise.all(chunksToLoad.map((chunkNum) => loadChunk(chunkNum)));
    evictDistantChunks(targetChunk);
  };

  const clearChunks = () => {
    loadedChunksRef.current.clear();
    loadingChunksRef.current.clear();
  };

  return { loadChunksAround, clearChunks };
}
