import { useState, useRef, useEffect } from "react";

export function usePlayback(
  totalSnapshots,
  snapshots,
  currentIndex,
  setCurrentIndex
) {
  const [isPlaying, setIsPlaying] = useState(false);
  const playIntervalRef = useRef(null);

  const handlePlayStop = () => {
    if (isPlaying) {
      setIsPlaying(false);
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current);
        playIntervalRef.current = null;
      }
    } else {
      const maxIndex =
        totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1;
      if (currentIndex < maxIndex) {
        setIsPlaying(true);
        //advance current index automatically every 500ms
        playIntervalRef.current = setInterval(() => {
          setCurrentIndex((prev) => {
            const next = prev + 1;
            const max =
              totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1;
            if (next >= max) {
              setIsPlaying(false);
              if (playIntervalRef.current) {
                clearInterval(playIntervalRef.current);
                playIntervalRef.current = null;
              }
              return max;
            }
            return next;
          });
        }, 500);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current);
      }
    };
  }, []);

  const stopPlayback = () => {
    setIsPlaying(false);
    if (playIntervalRef.current) {
      clearInterval(playIntervalRef.current);
      playIntervalRef.current = null;
    }
  };

  return { isPlaying, handlePlayStop, stopPlayback };
}
