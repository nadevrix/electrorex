import { Fragment, type ReactNode } from "react";
import { Reveal } from "@/components/Reveal";
import { Thing } from "@/components/Thing";
import { T } from "@/lib/i18n";

/** Code that writes itself line by line when it is reached. first is the place of its first line in the queue. */
function Typed({ title, first, lines }: { title: string; first: number; lines: ReactNode[] }) {
  return (
    <div className="slate-card min-w-0 p-5 sm:p-7">
      <h4 className="font-sans text-base font-bold text-bone-soft"><T>{title}</T></h4>
      <pre className="code mt-3 whitespace-pre-wrap sm:text-[0.9rem]">
        <code>
          {lines.map((line, i) => (
            <Fragment key={i}>
              <span className="types" style={{ "--i": first + i } as React.CSSProperties}>
                {line}
              </span>
              {"\n"}
            </Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
}

/** What each of the two boards of the film runs, and the coin that goes from one to the other. The code is the same in every language. */
export function TwoBoards() {
  return (
    <Reveal className="no-rise relative mt-7 grid gap-5 lg:grid-cols-2 lg:gap-12">
      <Typed
        title="On the T-Rex"
        first={0}
        lines={[
          <i key="0">{"// The battery is low"}</i>,
          <>
            {"auto dinner = "}
            <b>board.wallet.send</b>
            {"(machine, "}
            <b>{'"0.002"'}</b>
            {");"}
          </>,
          " ",
          <>
            {"if ("}
            <b>board.wallet.wait</b>
            {"(dinner)) eat();"}
          </>,
        ]}
      />
      <Thing name="coin" width={72} className="crosses" />
      <Typed
        title="On the machine"
        first={6}
        lines={[
          <i key="0">{"// Until the next customer pays"}</i>,
          <>
            {"if ("}
            <b>board.wallet.waitForPayment</b>
            {"("}
            <b>{'"0.002"'}</b>
            {")) {"}
          </>,
          "  dropBattery();",
          "}",
        ]}
      />
    </Reveal>
  );
}
