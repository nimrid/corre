import { memo, useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import { getChartThemePalette } from "@/utils/investingHelpers";

const StockHeatmapWidget = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolvedTheme } = useTheme();
  const palette = getChartThemePalette(resolvedTheme);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Reset previous instance to avoid duplicate embeds on remount
    container.innerHTML = "";

    const script = document.createElement("script");
    script.src =
      "https://s3.tradingview.com/external-embedding/embed-widget-stock-heatmap.js";
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = JSON.stringify({
      dataSource: "SPX500",
      blockSize: "market_cap_basic",
      blockColor: "change",
      grouping: "sector",
      locale: "en",
      symbolUrl: "",
      colorTheme: palette.colorTheme,
      exchanges: [],
      hasTopBar: false,
      isDataSetEnabled: false,
      isZoomEnabled: true,
      hasSymbolTooltip: true,
      isMonoSize: false,
      width: "100%",
      height: "100%",
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = "";
    };
  }, [palette.colorTheme]);

  return (
    <div
      className="tradingview-widget-container h-full w-full"
      ref={containerRef}
    >
      <div className="tradingview-widget-container__widget h-full w-full" />
    </div>
  );
};

export default memo(StockHeatmapWidget);
