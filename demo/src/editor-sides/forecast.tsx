import type { SideColumnRenderProps } from "@chulane/rivto-page";
import { Cloud, CloudDrizzle, CloudSun, Sun } from "lucide-react";

/** Sample conditions for the journal's walk, independent of live weather services. */
const hours = [
  ["07:00", Cloud, "Cloudy", 12],
  ["09:00", CloudSun, "Partly cloudy", 15],
  ["11:00", Sun, "Sunny", 18],
  ["13:00", Sun, "Sunny", 21],
  ["15:00", CloudSun, "Partly cloudy", 19],
  ["17:00", CloudDrizzle, "Drizzle", 16],
] as const;

/**
 * Centers the forecast below the whole anchor and makes room before the next block.
 *
 * @param props - Registered forecast column snapshot and Page components.
 * @param props.bridge - Measures and positions the wide card relative to the Page.
 * @param props.items - Forecasts in insertion order at each anchor.
 * @returns A column extending a quarter of the Page width into each margin on wide screens.
 */
export function ForecastColumn({ bridge, items }: SideColumnRenderProps) {
  return (
    <bridge.Column position="center" width="150%" alignment="after" spacing="reserve">
      {items.map((item) => (
        <bridge.Item key={item.id} item={item} />
      ))}
    </bridge.Column>
  );
}

/**
 * Displays the sample hourly forecast as a single card across the journal.
 *
 * @returns The walk location and six readings with temperatures in Celsius.
 */
export function Forecast() {
  return (
    <section className="demo-forecast" aria-label="Hourly forecast">
      <header>
        <strong>Birch Lake</strong>
        <span>Saturday · °C</span>
      </header>
      {hours.map(([time, Icon, condition, temperature]) => (
        <div key={time}>
          <time>{time}</time>
          <Icon role="img" aria-label={condition} size={26} />
          <strong>{temperature}°</strong>
        </div>
      ))}
    </section>
  );
}
