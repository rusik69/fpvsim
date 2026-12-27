import {
  AIRCRAFT_CLASS_LABELS,
  AIRCRAFT_CLASS_ORDER,
  AIRCRAFT_LIST,
  getAircraftSpec,
  type AircraftId
} from '../content/aircraft';

function summaryFor(id: AircraftId): string {
  const spec = getAircraftSpec(id);
  if (spec.kind === 'wing') {
    return `mass ${spec.massKg.toFixed(2)} kg · ${spec.maxThrustN.toFixed(1)} N · wingspan ${spec.wingspanM.toFixed(2)} m · wing area ${spec.wingAreaM2.toFixed(2)} m² · ${(spec.topSpeedMs * 3.6).toFixed(0)}/${(spec.stallSpeedMs * 3.6).toFixed(0)} km/h · ${spec.batteryCells}S ${spec.batteryCapacityMah} mAh`;
  }
  return `mass ${spec.massKg.toFixed(2)} kg · ${spec.maxThrustN.toFixed(1)} N · ${spec.batteryCells}S ${spec.batteryCapacityMah} mAh · ${spec.wheelbaseMm} mm`;
}

export function AircraftSelect({
  value,
  onChange,
  id = 'aircraft-select',
  testId = 'aircraft-select',
  summaryTestId = 'aircraft-summary',
  showSummary = true
}: {
  value: AircraftId;
  onChange: (id: AircraftId) => void;
  id?: string;
  testId?: string;
  summaryTestId?: string;
  showSummary?: boolean;
}) {
  const spec = getAircraftSpec(value);
  return (
    <div className="aircraft-select">
      <select
        id={id}
        data-testid={testId}
        value={spec.id}
        onChange={(e) => onChange(e.target.value as AircraftId)}
      >
        {AIRCRAFT_CLASS_ORDER.map((cls) => (
          <optgroup key={cls} label={AIRCRAFT_CLASS_LABELS[cls]}>
            {AIRCRAFT_LIST.filter((aircraft) => aircraft.class === cls).map((aircraft) => (
              <option key={aircraft.id} value={aircraft.id}>
                {aircraft.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {showSummary ? (
        <p className="field-hint aircraft-summary" data-testid={summaryTestId}>
          {summaryFor(spec.id)}
        </p>
      ) : null}
    </div>
  );
}
