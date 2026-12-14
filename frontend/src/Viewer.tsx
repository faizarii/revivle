import { useRef, useState } from "react";
import { ArrowsOutIcon, CaretLeftIcon, CaretRightIcon, XIcon } from "@phosphor-icons/react";

type Props = {
  before: string;
  after?: string;
  description: string;
  ratio: number;
};

export default function Viewer({ before, after, description, ratio }: Props) {
  const [split, setSplit] = useState(38);
  const dialog = useRef<HTMLDialogElement>(null);

  function plate(expanded: boolean) {
    return (
      <div className={`viewer ${expanded ? "expanded" : ""}`}>
        <div className="plate" style={{ width: `min(100%, ${ratio * 100}cqh)`, aspectRatio: ratio }}>
          <img className="scan" src={before} alt={description} draggable={false} />
          {after && (
            <>
              <img className="scan" src={after} alt={`Processed ${description}`}
                style={{ clipPath: `inset(0 0 0 ${split}%)` }} draggable={false} />
              <input aria-label="Compare before and after" type="range"
                min="0" max="100" value={split}
                aria-valuetext={`${split}% before, ${100 - split}% after`}
                onChange={(event) => setSplit(event.currentTarget.valueAsNumber)} />
              <div className="divider" style={{ left: `${split}%` }}>
                <span className="handle">
                  <CaretLeftIcon weight="bold" /><CaretRightIcon weight="bold" />
                </span>
              </div>
            </>
          )}
        </div>
        {(!after || split > 0) && <span className="photo-tag left-0">{after ? "Before" : "Original"}</span>}
        {after && split < 100 && <span className="photo-tag right-0">After</span>}
        <button className="enlarge" aria-label={expanded ? "Close enlarged photo" : "Enlarge photo"}
          onClick={() => expanded ? dialog.current?.close() : dialog.current?.showModal()}>
          {expanded ? <XIcon /> : <ArrowsOutIcon />}
        </button>
      </div>
    );
  }

  return (
    <>
      {plate(false)}
      <dialog className="lightbox" ref={dialog} aria-label="Enlarged photo">
        {plate(true)}
      </dialog>
    </>
  );
}
