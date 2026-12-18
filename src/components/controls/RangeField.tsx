type RangeFieldProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
};

/**
 * 实验室参数滑块。数值写回状态总线，不直接改场景节点。
 */
export function RangeField({ label, value, onChange }: RangeFieldProps) {
  return (
    <label className="range">
      <span className="range-top">
        <span>{label}</span>
        <span>{String(value).padStart(2, "0")}</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
