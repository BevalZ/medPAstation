#![forbid(unsafe_code)]
use clinical_app::{Event, JobKey, JobQueue};
use clinical_core::{Citation, Document, Line, Source};
use std::collections::HashMap;

const FIXTURE: &str = include_str!("../../../fixtures/lines.tsv");

fn parse_fixture(input: &str) -> Result<HashMap<Source, Document>, String> {
    let mut rows = input.lines().enumerate();
    let header = "date\tdoc\trevision\tline_id\tstart_ms\tend_ms\ttext";
    if rows.next() != Some((0, header)) {
        return Err("invalid fixture header".into());
    }
    let mut groups: HashMap<Source, Vec<Line>> = HashMap::new();
    for (index, row) in rows {
        let row_number = index + 1;
        let fields: [&str; 7] = row.split('\t').collect::<Vec<_>>().try_into()
            .map_err(|_| format!("row {row_number}: expected 7 fields"))?;
        let [date, doc, revision, id, start, end, text] = fields;
        let number = |value: &str, field: &str| {
            value.parse::<u64>().map_err(|_| format!("row {row_number}: invalid {field}"))
        };
        let source = Source::new(date, doc, number(revision, "revision")?)
            .map_err(|err| format!("row {row_number}: {err:?}"))?;
        groups.entry(source).or_default().push(Line {
            id: number(id, "line_id")?,
            start_ms: number(start, "start_ms")?,
            end_ms: number(end, "end_ms")?,
            text: text.into(),
        });
    }
    groups.into_iter()
        .map(|(source, lines)| {
            let doc = Document::new(source.clone(), lines)
                .map_err(|err| format!("invalid fixture document: {err:?}"))?;
            Ok((source, doc))
        })
        .collect()
}

fn demo_source(doc: &str) -> Result<Source, String> {
    Source::new("2030-01-02", doc, 1).map_err(|err| format!("invalid selection: {err:?}"))
}

fn main() -> Result<(), String> {
    let documents = parse_fixture(FIXTURE)?;
    println!("演示数据 / 模拟处理 | confirmed 仅表示原话片段匹配");
    for (doc, quotes) in [
        ("main", vec!["稍后复核", "记录完成"]),
        ("special-demo", vec!["记录完成"]),
    ] {
        let selected = demo_source(doc)?;
        let d = documents.get(&selected).ok_or("missing demo document")?;
        let refs: Vec<_> = quotes
            .into_iter()
            .map(|quote| Citation {
                source: d.source(),
                line_id: 1,
                quote,
            })
            .collect();
        let p = d.preview_for(&selected, &refs).map_err(|err| format!("preview: {err:?}"))?;
        println!("{}: {} confirmed, {} review", doc, p.confirmed, p.review);
    }
    let mut queue = JobQueue::default();
    let id = queue.enqueue(JobKey {
        workspace: "demo".into(),
        operation: "transcribe".into(),
        source: demo_source("main")?,
        options_fingerprint: "mock".into(),
    });
    queue.apply(id, 1, Event::Start).map_err(|err| format!("start: {err:?}"))?;
    let restored = JobQueue::restore(queue.snapshot());
    let job = restored.get(id).ok_or("missing restored job")?;
    println!("模拟内存快照恢复: Running -> {:?}", job.state);
    Ok(())
}

#[test]
fn malformed_fixture_reports_row_or_field_without_echoing_text() {
    let header = "date\tdoc\trevision\tline_id\tstart_ms\tend_ms\ttext";
    for (row, reason) in [
        ("bad", "7 fields"),
        ("2030-02-30\tmain\t1\t1\t0\t1\tsample", "InvalidDate"),
        ("2030-01-02\tmain\t1\tbad\t0\t1\tsample", "line_id"),
        ("2030-01-02\tmain\t1\t1\t1\t1\tsample", "InvalidTime"),
    ] {
        let err = parse_fixture(&format!("{header}\n{row}")).unwrap_err();
        assert!(err.contains(reason), "{err}");
        assert!(!err.contains("sample"));
    }
}

#[test]
fn fixture_isolates_same_line_number() {
    let documents = parse_fixture(FIXTURE).unwrap();
    let a = &documents[&demo_source("main").unwrap()];
    let b = &documents[&demo_source("special-demo").unwrap()];
    assert_eq!(a.lines()[0].id, b.lines()[0].id);
    assert_ne!(a.lines()[0].text, b.lines()[0].text);
    let quote = Citation {
        source: a.source(),
        line_id: 1,
        quote: "记录完成",
    };
    assert_eq!(a.check(&quote), clinical_core::Check::Review);
    assert_eq!(b.check(&quote), clinical_core::Check::WrongDocument);
}
