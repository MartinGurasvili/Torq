import { TorqLogo } from "@/components/TorqLogo";
import styles from "./KitHero.module.css";

export function KitHero() {
  return (
    <figure className={styles.hero}>
      <div className={styles.frame}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className={styles.art}
          src="/placeholders/advertise-kit.jpg"
          alt="Placeholder study of a mountain pass for the media kit. Not a TORQ photograph."
          width={1600}
          height={900}
        />
      </div>
      <figcaption className={styles.caption}>
        <i>Pass study, placeholder still</i>
        <TorqLogo className="torq-caption-logo" />
      </figcaption>
    </figure>
  );
}
