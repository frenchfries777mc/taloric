-- Taloric 프로젝트 자료에 PDF 와 사진을 넣고, 프로젝트 개수 제한(5개)을 없앤다.
-- 먼저 20261129210000_taloric_projects.sql 이 적용되어 있어야 한다. 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음).
--
-- 자료 종류(kind):
--   note(메모), file(글자 파일), photo(사진을 사진 읽기로 옮긴 글. 사진 자체는 저장하지 않는다), pdf(브라우저에서 뽑은 PDF 글, 쪽 표시 [p.N] 포함. PDF 파일은 저장하지 않는다)
-- 한도:
--   프로젝트 개수: 없음
--   프로젝트당 자료 8개(그대로)
--   note/file/photo 글자 합 12,000자(그대로, 질문마다 전부 붙는다)
--   pdf 하나 40,000자(질문마다 가까운 부분만 붙인다. 12,000자 합에는 넣지 않는다)
--   표 전체가 20MB 를 넘으면 새 자료는 막는다(무료 DB 용량 보호, 그대로)
-- 바꾸려면 아래 숫자와 js/projects.js 의 LIMITS 를 같이 고친다.

alter table public.taloric_project_items drop constraint if exists taloric_project_items_kind_check;
alter table public.taloric_project_items add constraint taloric_project_items_kind_check check (kind in ('note', 'file', 'pdf', 'photo'));
alter table public.taloric_project_items drop constraint if exists taloric_project_items_text_check;
alter table public.taloric_project_items add constraint taloric_project_items_text_check check (char_length(text) between 1 and 40000);

create or replace function public.taloric_project_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
declare
  total integer;
begin
  -- 프로젝트 개수 제한은 없다. 자료 한도만 사용자별로 잠가서 센다(동시에 여러 번 눌러도 넘지 않게).
  if tg_table_name <> 'taloric_project_items' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_project:' || new.user_id::text, 0));
  if tg_op = 'INSERT' then
    if (select count(*) from public.taloric_project_items where project_id = new.project_id) >= 8 then
      raise exception 'taloric_item_limit' using errcode = 'P0001';
    end if;
    if pg_total_relation_size('public.taloric_project_items') > 20 * 1024 * 1024 then
      raise exception 'taloric_project_space' using errcode = 'P0001';
    end if;
  end if;
  if new.kind = 'pdf' then
    if char_length(new.text) > 40000 then
      raise exception 'taloric_pdf_chars' using errcode = 'P0001';
    end if;
  else
    select coalesce(sum(char_length(text)), 0) into total from public.taloric_project_items
      where project_id = new.project_id and id <> new.id and kind <> 'pdf';
    if total + char_length(new.text) > 12000 then
      raise exception 'taloric_item_chars' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- 프로젝트 표에는 이제 지킬 한도가 없다
drop trigger if exists taloric_projects_guard on public.taloric_projects;
drop trigger if exists taloric_project_items_guard on public.taloric_project_items;
create trigger taloric_project_items_guard before insert or update of text, kind on public.taloric_project_items for each row execute function public.taloric_project_guard();
