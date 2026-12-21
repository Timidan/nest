"use client";

import { useRef, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import { INDEXES } from "@/lib/indexes";
import { Hint, Logo, nameOf } from "./shared";
import s from "./index-carousel.module.css";

export function IndexCarousel({ onPick }: {
  onPick: (members: string[]) => void;
}) {
  const [at, setAt] = useState(0);
  const still = useReducedMotion();
  const dragged = useRef(false);
  const count = INDEXES.length;

  const wrap = (i: number) => (i + count) % count;
  const turn = (by: number) => setAt(i => wrap(i + by));
  const current = INDEXES[at];

  return (
    <section
      className={s.carousel}
      aria-label="Stock mixes"
      aria-roledescription="carousel"
      onKeyDown={e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

        e.preventDefault();
        turn(e.key === "ArrowRight" ? 1 : -1);
      }}
    >
      <div className={s.top}>
        <Hint
          className={s.hint}
          label="Each mix gives every company the same weight."
        >
          Indexes
        </Hint>

        <span aria-live="polite" aria-atomic="true">
          {current.name} · {at + 1} of {count}
        </span>
      </div>

      <motion.div
        className={s.deck}
        data-base-ui-swipe-ignore=""
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={still ? 0 : .14}
        dragMomentum={false}
        onPointerDownCapture={() => {
          dragged.current = false;
        }}
        onDragStart={() => {
          dragged.current = true;
        }}
        onClickCapture={e => {
          // A swipe ending over a button must not also activate it.
          // Keyboard clicks have detail 0.
          if (dragged.current && e.detail) e.stopPropagation();
        }}
        onDragEnd={(_, { offset, velocity }) => {
          const dx = Math.abs(offset.x) >= 32
            ? offset.x
            : Math.abs(velocity.x) > 320
              ? velocity.x
              : 0;

          if (dx) turn(dx < 0 ? 1 : -1);
        }}
      >
        {INDEXES.map(({ id, name, members }, i) => (
          <div
            key={id}
            className={s.card}
            aria-hidden={i !== at}
            data-side={
              i === at ? "front" :
              i === wrap(at - 1) ? "left" : "right"
            }
          >
            <strong>{name}</strong>

            <ul>
              {members.map(t => (
                <li key={t}>
                  <Logo t={t} size={24} />
                  {nameOf(t)}
                </li>
              ))}
            </ul>
          </div>
        ))}

        <button
          type="button"
          className={s.side}
          aria-label={`Previous mix, ${INDEXES[wrap(at - 1)].name}`}
          onClick={() => turn(-1)}
        >
          <CaretLeft size={22} weight="bold" aria-hidden />
        </button>

        <button
          type="button"
          className={s.pick}
          onClick={() => onPick([...current.members])}
        >
          Use this mix
        </button>

        <button
          type="button"
          className={s.side}
          aria-label={`Next mix, ${INDEXES[wrap(at + 1)].name}`}
          onClick={() => turn(1)}
        >
          <CaretRight size={22} weight="bold" aria-hidden />
        </button>
      </motion.div>
    </section>
  );
}
