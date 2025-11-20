import { generateHistoricalColors } from "./colors";

//file contains preprocessing: sorting and normalization of visualization data
export function getVisualizationData(snapshots, currentIndex, totalSnapshots) {
  if (snapshots.length === 0 || totalSnapshots === 0) return null;

  const currentSnapshot = snapshots[currentIndex];
  if (!currentSnapshot) {
    return null;
  }

  const historyLength = Math.min(10, snapshots.length);
  const startIndex = Math.max(0, currentIndex - historyLength + 1);
  const historySnapshots = snapshots
    .slice(startIndex, currentIndex + 1)
    .filter((s) => s !== null);

  if (historySnapshots.length > 20) {
    return null;
  }

  const sortedBids = currentSnapshot.bidLevels
    .slice()
    .sort((a, b) => b.price - a.price)
    .slice(0, 10);

  const sortedAsks = currentSnapshot.askLevels
    .slice()
    .sort((a, b) => a.price - b.price)
    .slice(0, 10);

  const topBids = [];
  const bidPriceStep =
    sortedBids.length > 1
      ? (sortedBids[0].price - sortedBids[sortedBids.length - 1].price) /
        Math.max(9, sortedBids.length - 1)
      : 0.01;

  for (let i = 0; i < 10; i++) {
    if (i < sortedBids.length) {
      topBids.push({
        price: sortedBids[i].price,
        side: "bid",
        size: sortedBids[i].size,
        originalBidIndex: i,
      });
    } else {
      const lastPrice =
        sortedBids.length > 0
          ? sortedBids[sortedBids.length - 1].price
          : sortedAsks.length > 0
          ? sortedAsks[0].price - 0.01
          : 0;
      const missingPrice =
        lastPrice - bidPriceStep * (i - sortedBids.length + 1);
      topBids.push({
        price: Math.max(0, missingPrice),
        side: "bid",
        size: 0,
        originalBidIndex: i,
      });
    }
  }
  topBids.reverse();

  const topAsks = [];
  const askPriceStep =
    sortedAsks.length > 1
      ? (sortedAsks[sortedAsks.length - 1].price - sortedAsks[0].price) /
        Math.max(9, sortedAsks.length - 1)
      : 0.01;

  for (let i = 0; i < 10; i++) {
    if (i < sortedAsks.length) {
      topAsks.push({
        price: sortedAsks[i].price,
        side: "ask",
        size: sortedAsks[i].size,
        originalAskIndex: i,
      });
    } else {
      const lastPrice =
        sortedAsks.length > 0
          ? sortedAsks[sortedAsks.length - 1].price
          : sortedBids.length > 0
          ? sortedBids[0].price + 0.01
          : 0;
      const missingPrice =
        lastPrice + askPriceStep * (i - sortedAsks.length + 1);
      topAsks.push({
        price: missingPrice,
        side: "ask",
        size: 0,
        originalAskIndex: i,
      });
    }
  }

  const sortedLevels = [...topBids, ...topAsks].sort(
    (a, b) => a.price - b.price
  );

  const historicalData = historySnapshots
    .map((snapshot, idx) => {
      if (!snapshot || !snapshot.bidLevels || !snapshot.askLevels) {
        return null;
      }

      const snapBids = snapshot.bidLevels
        .slice()
        .sort((a, b) => b.price - a.price)
        .slice(0, 10);
      const snapAsks = snapshot.askLevels
        .slice()
        .sort((a, b) => a.price - b.price)
        .slice(0, 10);

      if (snapBids.length === 0 && snapAsks.length === 0) {
        return null;
      }

      const snapPrices = [
        ...snapBids.map((b) => b.price),
        ...snapAsks.map((a) => a.price),
      ];
      const snapMin = Math.min(...snapPrices);
      const snapMax = Math.max(...snapPrices);
      const snapRange = snapMax - snapMin;

      if (snapRange <= 0 || !isFinite(snapRange)) {
        return null;
      }

      const dataPoint = {
        time: startIndex + idx,
        snapshotIndex: startIndex + idx,
        _snapMin: snapMin,
        _snapMax: snapMax,
      };

      sortedLevels.forEach((levelInfo, levelIdx) => {
        let matchingLevel = null;

        if (
          levelInfo.side === "bid" &&
          levelInfo.originalBidIndex !== undefined
        ) {
          const bidPosition = levelInfo.originalBidIndex;
          if (bidPosition < snapBids.length) {
            matchingLevel = snapBids[bidPosition];
          }
        } else if (
          levelInfo.side === "ask" &&
          levelInfo.originalAskIndex !== undefined
        ) {
          const askPosition = levelInfo.originalAskIndex;
          if (askPosition < snapAsks.length) {
            matchingLevel = snapAsks[askPosition];
          }
        }

        if (matchingLevel && snapRange > 0) {
          const normalizedPrice = (matchingLevel.price - snapMin) / snapRange;
          dataPoint[`level_${levelIdx}`] = normalizedPrice;
        } else {
          dataPoint[`level_${levelIdx}`] = null;
        }
      });

      return dataPoint;
    })
    .filter((dp) => dp !== null);

  const historicalKeys = sortedLevels.map((_, idx) => `level_${idx}`);
  const historicalLabels = sortedLevels.map((levelInfo) => {
    if (levelInfo.side === "bid") {
      const bidNumber =
        10 -
        (levelInfo.originalBidIndex !== undefined
          ? levelInfo.originalBidIndex
          : 0);
      return `Bid ${bidNumber}`;
    } else {
      const askNumber =
        (levelInfo.originalAskIndex !== undefined
          ? levelInfo.originalAskIndex
          : 0) + 1;
      return `Ask ${askNumber}`;
    }
  });
  const historicalColors = generateHistoricalColors(historicalLabels);

  const orderbookData = [];

  topBids.forEach((levelInfo) => {
    orderbookData.push({
      price: `$${levelInfo.price.toFixed(4)}`,
      priceValue: levelInfo.price,
      bid: levelInfo.size,
      ask: 0,
    });
  });

  topAsks.forEach((levelInfo) => {
    orderbookData.push({
      price: `$${levelInfo.price.toFixed(4)}`,
      priceValue: levelInfo.price,
      bid: 0,
      ask: levelInfo.size,
    });
  });

  const historicalPrices = sortedLevels.map((l) => l.price);
  const historicalSides = sortedLevels.map((l) => l.side);

  return {
    historicalData,
    historicalKeys,
    historicalColors,
    historicalLabels,
    historicalPrices,
    historicalSides,
    startIndex,
    orderbookData,
    yAxisMin: 0,
    yAxisMax: 1,
  };
}
