import YouTube from "@/site/components/YouTube";

// "How to use the BIB clips" video (bibCollection.clipsVideo), on the Race Info BIB card and the Race ready page.
export default function BibClipsVideo({ id }: { id: string }) {
  return (
    <div className="bib-clips">
      <h4>📌 How to pin your BIB with the clips</h4>
      <p className="hi">बिब क्लिप से अपना बिब कैसे लगाएँ</p>
      <YouTube id={id} title="How to use the LetsRun BIB clips to secure your BIB" />
    </div>
  );
}
