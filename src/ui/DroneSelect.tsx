import {
  DRONE_CLASS_LABELS,
  DRONE_CLASS_ORDER,
  DRONE_LIST,
  getDroneSpec,
  type DroneId
} from '../content/drones';

export function DroneSelect({
  value,
  onChange
}: {
  value: DroneId;
  onChange: (id: DroneId) => void;
}) {
  const spec = getDroneSpec(value);
  return (
    <div className="drone-select">
      <select
        id="drone-select"
        data-testid="drone-select"
        value={spec.id}
        onChange={(e) => onChange(e.target.value as DroneId)}
      >
        {DRONE_CLASS_ORDER.map((cls) => (
          <optgroup key={cls} label={DRONE_CLASS_LABELS[cls]}>
            {DRONE_LIST.filter((drone) => drone.class === cls).map((drone) => (
              <option key={drone.id} value={drone.id}>
                {drone.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <p className="field-hint drone-summary" data-testid="drone-summary">
        {`mass ${spec.massKg.toFixed(2)} kg · ${spec.maxThrustN.toFixed(1)} N · ${spec.batteryCells}S ${spec.batteryCapacityMah} mAh · ${spec.wheelbaseMm} mm`}
      </p>
    </div>
  );
}
