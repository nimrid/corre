import { memo, useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import { getChartThemePalette } from "@/utils/investingHelpers";

interface TradingViewWidgetProps {
  /**
   * Full TradingView symbol string, e.g. "CRYPTO:TSLAXUSD|1D".
   */
  symbol: string;
}

const TradingViewWidget = ({ symbol }: TradingViewWidgetProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolvedTheme } = useTheme();
  const { colorTheme } = getChartThemePalette(resolvedTheme);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const palette = getChartThemePalette(colorTheme);

    // Clear any previous widget instance before injecting a new one
    container.innerHTML = "";

    const script = document.createElement("script");
    script.src =
      "https://s3.tradingview.com/external-embedding/embed-widget-symbol-overview.js";
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = JSON.stringify({
      lineWidth: 2,
      lineType: 0,
      chartType: "area",
      fontColor: palette.fontColor,
      gridLineColor: palette.gridLineColor,
      volumeUpColor:
        palette.colorTheme === "dark"
          ? "rgba(74, 222, 128, 0.35)"
          : "rgba(21, 115, 71, 0.35)",
      volumeDownColor:
        palette.colorTheme === "dark"
          ? "rgba(248, 113, 113, 0.35)"
          : "rgba(200, 30, 50, 0.35)",
      backgroundColor: palette.backgroundColor,
      widgetFontColor: palette.widgetFontColor,
      upColor: palette.positiveStroke,
      downColor: palette.negativeStroke,
      borderUpColor: palette.positiveStroke,
      borderDownColor: palette.negativeStroke,
      wickUpColor: palette.positiveStroke,
      wickDownColor: palette.negativeStroke,
      colorTheme: palette.colorTheme,
      isTransparent: false,
      locale: "en",
      chartOnly: false,
      scalePosition: "right",
      scaleMode: "Normal",
      fontFamily:
        "-apple-system, BlinkMacSystemFont, Trebuchet MS, Roboto, Ubuntu, sans-serif",
      valuesTracking: "1",
      changeMode: "price-and-percent",
      symbols: [[symbol]],
      dateRanges: [
        "1d|1",
        "1m|30",
        "3m|60",
        "12m|1D",
        "60m|1W",
        "all|1M",
      ],
      fontSize: "10",
      headerFontSize: "medium",
      autosize: true,
      width: "100%",
      height: "100%",
      noTimeScale: false,
      hideDateRanges: false,
      hideMarketStatus: false,
      hideSymbolLogo: false,
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = "";
    };
  }, [symbol, colorTheme]);

  return (
    <div className="tradingview-widget-container" ref={containerRef}>
      <div className="tradingview-widget-container__widget" />
    </div>
  );
};

export default memo(TradingViewWidget);
