#![forbid(unsafe_code)]
use clinical_app::{Event, JobKey, JobQueue};
use clinical_core::Citation;

fn main() -> Result<(), String> {
    let documents = clinical_demo::demo_documents()?;
    println!("演示数据 / 模拟处理 | confirmed 仅表示原话片段匹配");
    for (d, quotes) in documents.iter().zip([vec!["稍后复核", "记录完成"], vec!["记录完成"]]) {
        let selected = d.source();
        let refs: Vec<_> = quotes
            .into_iter()
            .map(|quote| Citation {
                source: d.source(),
                line_id: 1,
                quote,
            })
            .collect();
        let p = d.preview_for(selected, &refs).map_err(|err| format!("preview: {err:?}"))?;
        println!("{}: {} confirmed, {} review", selected.doc(), p.confirmed, p.review);
    }
    let mut queue = JobQueue::default();
    let id = queue.enqueue(JobKey {
        workspace: "demo".into(),
        operation: "transcribe".into(),
        source: documents[0].source().clone(),
        options_fingerprint: "mock".into(),
    });
    queue.apply(id, 1, Event::Start).map_err(|err| format!("start: {err:?}"))?;
    let restored = JobQueue::restore(queue.snapshot());
    let job = restored.get(id).ok_or("missing restored job")?;
    println!("模拟内存快照恢复: Running -> {:?}", job.state);
    Ok(())
}
