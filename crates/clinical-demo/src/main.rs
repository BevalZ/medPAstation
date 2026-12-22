#![forbid(unsafe_code)]
use clinical_app::{Event, JobKey, JobQueue};

fn main() -> Result<(), String> {
    let documents = clinical_demo::demo_documents()?;
    println!("演示数据 / 模拟处理 | confirmed 仅表示原话片段匹配");
    for d in &documents {
        let selected = d.source();
        let p = clinical_demo::demo_preview(d, selected)?;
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
