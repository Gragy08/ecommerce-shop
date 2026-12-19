// Initial TinyMCE
const initialTinyMCE = () => {
  tinymce.init({
    selector: '[textarea-mce]',
    license_key: 'gpl',
    plugins: [
      'accordion', 'anchor', 'autolink', 'charmap', 'codesample', 'emoticons', 'link', 'autoresize', 'lists', 'media', 'searchreplace', 'table', 'visualblocks', 'wordcount', 'image'
    ],
    toolbar: 'undo redo | blocks fontfamily fontsize | bold italic underline strikethrough | link media table | align lineheight | numlist bullist indent outdent | emoticons charmap | removeformat | image',
    init_instance_callback: (editor) => {
      editor.on("OpenWindow", () => {
        const title = document.querySelector(".tox .tox-dialog__title")?.innerHTML;
        if(title == "Insert/Edit Media" || title == "Insert/Edit Image") {
          const inputSource = document.querySelector(`.tox input.tox-textfield[type="url"]`);
          inputSource.value = domainCDN;
        }
      })
    }
  });
}
initialTinyMCE();
// End Initial TinyMCE

// Create an instance of Notyf
var notyf = new Notyf({
  duration: 3000,
  position: {
    x:'right',
    y:'top'
  },
  dismissible: true
});

const notifyData = sessionStorage.getItem("notify");
if(notifyData) {
  const { type, message } = JSON.parse(notifyData);
  if(type == "error") {
    notyf.error(message);
  } else if(type == "success") {
    notyf.success(message);
  }
  sessionStorage.removeItem("notify");
}

const drawNotify = (type, message) => {
  sessionStorage.setItem("notify", JSON.stringify({
    type: type,
    message: message
  }));
}

// Khởi tạo JSON Editor
const jsonEditor = document.querySelector("[json-editor]");
if(jsonEditor) {
  const editor = new JSONEditor(jsonEditor, {
    mode: "tree",
    modes: ["text", "tree"],
  })

  // Dữ liệu mặc định
  const data = jsonEditor.getAttribute("data");
  editor.set(data ? JSON.parse(data) : {});

  // Lưu editor vào đối tượng window để dùng khi submit
  window.blockJsonEditor = editor;
}
// Hết Khởi tạo JSON Editor

// articleCreateCategoryForm
const articleCreateCategoryForm = document.querySelector("#articleCreateCategoryForm");
if(articleCreateCategoryForm) {
  const validator = new JustValidate('#articleCreateCategoryForm');

  validator
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên danh mục!',
      },
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!',
      },
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const parent = event.target.parent.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      // const description = event.target.description.value;
      const description = tinymce.get("description").getContent();

      // Tạo formData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("parent", parent);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);

      fetch(`/${pathAdmin}/article/category/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify(data.code, data.message);
            location.reload();
          }
        })
    });
}
// End articleCreateCategoryForm

// articleEditCategoryForm
const articleEditCategoryForm = document.querySelector("#articleEditCategoryForm");
if(articleEditCategoryForm) {
  const validator = new JustValidate('#articleEditCategoryForm');

  validator
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên danh mục!',
      },
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!',
      },
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const parent = event.target.parent.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const description = tinymce.get("description").getContent();

      // Tạo formData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("parent", parent);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);

      fetch(`/${pathAdmin}/article/category/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    });
}
// End articleEditCategoryForm

// btn-generate-slug
const buttonGenerateSlug = document.querySelector("[btn-generate-slug]");
if(buttonGenerateSlug) {
  buttonGenerateSlug.addEventListener("click", () => {
    const modalName = buttonGenerateSlug.getAttribute("btn-generate-slug");
    const from = buttonGenerateSlug.getAttribute("from");
    const to = buttonGenerateSlug.getAttribute("to");
    const string = document.querySelector(`[name="${from}"]`).value;
    
    const dataFinal = {
      string: string,
      modalName: modalName
    };

    fetch(`/${pathAdmin}/helper/generate-slug`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(dataFinal)
    })
      .then(res => res.json())
      .then(data => {
        if(data.code == "error") {
          notyf.error(data.message);
        }

        if(data.code == "success") {
          document.querySelector(`[name="${to}"]`).value = data.slug;
        }
      })
  })
}
// End btn-generate-slug

// button-api
const listButtonApi = document.querySelectorAll("[button-api]");
if(listButtonApi.length > 0) {
  listButtonApi.forEach(button => {
    button.addEventListener("click", () => {
      const method = button.getAttribute("data-method");
      const api = button.getAttribute("data-api");

      fetch(api, {
        method: method || "GET"
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify(data.code, data.message);
            location.reload();
          }
        })
    })
  })
}
// End button-api

// form-search
const formSearch = document.querySelector("[form-search]");
if(formSearch) {
  const url = new URL(window.location.href);

  formSearch.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = event.target.keyword.value;
    if(value) {
      url.searchParams.set("keyword", value);
    } else {
      url.searchParams.delete("keyword");
    }
    window.location.href = url.href;
  })

  // Hiển thị giá trị mặc định
  const valueCurrent = url.searchParams.get("keyword");
  if(valueCurrent) {
    formSearch.keyword.value = valueCurrent;
  }
}
// End form-search

// pagination
const pagination = document.querySelector("[pagination]");
if(pagination) {
  const url = new URL(window.location.href);

  pagination.addEventListener("change", () => {
    const value = pagination.value;
    if(value) {
      url.searchParams.set("page", value);
    } else {
      url.searchParams.delete("page");
    }
    window.location.href = url.href;
  })

  // Hiển thị giá trị mặc định
  const valueCurrent = url.searchParams.get("page");
  if(valueCurrent) {
    pagination.value = valueCurrent;
  }
}
// End pagination

// button-copy
const listButtonCopy = document.querySelectorAll("[button-copy]");
if(listButtonCopy.length > 0) {
  listButtonCopy.forEach(button => {
    button.addEventListener("click", () => {
      const content = button.getAttribute("data-content");
      window.navigator.clipboard.writeText(content);
      notyf.success("Đã copy!");
    })
  })
}
// End button-copy

// Modal Preview File
const modalPreviewFile = document.querySelector("#modalPreviewFile");
if(modalPreviewFile) {
  const innerPreview = modalPreviewFile.querySelector(".inner-preview");

  // Sự kiện click button
  let buttonClicked = null;

  const listButtonPreviewFile = document.querySelectorAll("[button-preview-file]");
  listButtonPreviewFile.forEach(button => {
    button.addEventListener("click", () => {
      buttonClicked = button;
    })
  })

  // Sự kiện đóng modal
  modalPreviewFile.addEventListener('hidden.bs.modal', event => {
    buttonClicked = null;
    innerPreview.innerHTML = "";
  })

  // Sự kiện mở modal
  modalPreviewFile.addEventListener('shown.bs.modal', event => {
    const file = buttonClicked.getAttribute("data-file");
    const mimetype = buttonClicked.getAttribute("data-mimetype");

    // Nếu là file ảnh
    if(mimetype.includes("image")) {
      innerPreview.innerHTML = `
        <img src="${file}" width="100%" />
      `;
    }
    else if(mimetype.includes("audio")) {
      innerPreview.innerHTML = `
        <audio controls>
          <source src="${file}" />
        </audio>
      `;
    }
    else if(mimetype.includes("video")) {
      innerPreview.innerHTML = `
        <video controls width="100%">
          <source src="${file}" />
        </video>
      `;
    }
    else if(mimetype.includes("application/pdf")) {
      innerPreview.innerHTML = `
        <iframe src="${file}" width="100%" height="600px"></iframe>
      `;
    }
  })
}
// End Modal Preview File

// Modal Change File Name
const modalChangeFileName = document.querySelector("#modalChangeFileName");
if(modalChangeFileName) {
  const form = modalChangeFileName.querySelector("form");

  let buttonClicked = null;

  const listButtonChangeFileName = document.querySelectorAll("[button-change-file-name]");
  listButtonChangeFileName.forEach(button => {
    button.addEventListener("click", () => {
      buttonClicked = button;
    })
  })

  // Sự kiện đóng modal
  modalChangeFileName.addEventListener('hidden.bs.modal', event => {
    buttonClicked = null;
    form.fileId.value = "";
    form.fileName.value = "";
  })

  // Sự kiện mở modal
  modalChangeFileName.addEventListener('shown.bs.modal', event => {
    const fileId = buttonClicked.getAttribute("data-file-id");
    const fileName = buttonClicked.getAttribute("data-file-name");

    form.fileId.value = fileId;
    form.fileName.value = fileName;
  })

  // Sự kiện submit form
  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const fileId = form.fileId.value;
    const fileName = form.fileName.value;

    if(fileId && fileName) {
      const formData = new FormData();
      formData.append("fileName", fileName);

      fetch(`/${pathAdmin}/file-manager/change-file-name/${fileId}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify(data.code, data.message);
            location.reload();
          }
        })
    }
  })
}
// End Modal Change File Name

// Button Delete File
const listButtonDeleteFile = document.querySelectorAll("[button-delete-file]");
if(listButtonDeleteFile.length > 0) {
  listButtonDeleteFile.forEach(button => {
    button.addEventListener("click", () => {
      const fileId = button.getAttribute("data-file-id");
      const fileName = button.getAttribute("data-file-name");

      const isConfirm = confirm(`Bạn có chắc muốn xóa file: ${fileName}`);
      if(isConfirm) {
        fetch(`/${pathAdmin}/file-manager/delete-file/${fileId}`, {
          method: "DELETE"
        })
          .then(res => res.json())
          .then(data => {
            if(data.code == "error") {
              notyf.error(data.message);
            }

            if(data.code == "success") {
              drawNotify(data.code, data.message);
              location.reload();
            }
          })
      }
    })
  })
}
// End Button Delete File

// Form Create Folder
const formCreateFolder = document.querySelector("[form-create-folder]");
if(formCreateFolder) {
  formCreateFolder.addEventListener("submit", (event) => {
    event.preventDefault();
    const folderName = event.target.folderName.value;
    if(!folderName) {
      notyf.error("Vui lòng nhập tên folder");
      return;
    }

    // Tạo formData
    const formData = new FormData();
    formData.append("folderName", folderName);

    const urlParams = new URLSearchParams(window.location.search);
    const folderPath = urlParams.get("folderPath");
    if(folderPath) {
      formData.append("folderPath", folderPath);
    }

    fetch(`/${pathAdmin}/file-manager/folder/create`, {
      method: "POST",
      body: formData
    })
      .then(res => res.json())
      .then(data => {
        if(data.code == "error") {
          notyf.error(data.message);
        }

        if(data.code == "success") {
          drawNotify(data.code, data.message);
          location.reload();
        }
      })
  })
}
// End Form Create Folder

// Button To Folder
const listButtonToFolder = document.querySelectorAll("[button-to-folder]");
if(listButtonToFolder.length > 0) {
  const url = new URL(window.location.href);

  listButtonToFolder.forEach(button => {
    button.addEventListener("click", () => {
      let folderPath = button.getAttribute("data-folder-path");
      if(folderPath) {
        const urlParams = new URLSearchParams(window.location.search);
        const folderPathCurrent = urlParams.get("folderPath");
        if(folderPathCurrent) {
          folderPath = `${folderPathCurrent}/${folderPath}`;
        }
        url.searchParams.set("folderPath", folderPath);
      } else {
        url.searchParams.delete("folderPath");
      }
      window.location.href = url.href;
    })
  })
}
// End Button To Folder

// Breadcrumb Folder
const breadcumbFolder = document.querySelector("[breadcumb-folder]");
if(breadcumbFolder) {
  const urlParams = new URLSearchParams(window.location.search);
  const folderPath = urlParams.get("folderPath") || "";
  const listFolder = folderPath.split("/") || [];

  let htmls = `
    <li class="list-group-item bg-white">
      <a href="/${pathAdmin}/file-manager">
        <i class="la la-angle-double-right text-info me-2"></i>
        Media
      </a>
    </li>
  `;

  let path = "";
  listFolder.forEach((item, index) => {
    path += (index > 0 ? "/" : "") + listFolder[index];

    htmls += `
      <li class="list-group-item bg-white">
        <a href="/${pathAdmin}/file-manager?folderPath=${path}">
          <i class="la la-angle-double-right text-info me-2"></i>
          ${item}
        </a>
      </li>
    `;
  });
  breadcumbFolder.innerHTML = htmls;
}
// End Breadcrumb Folder

// Button Delete Folder
const listButtonDeleteFolder = document.querySelectorAll("[button-delete-folder]");
if(listButtonDeleteFolder.length > 0) {
  listButtonDeleteFolder.forEach(button => {
    button.addEventListener("click", () => {
      const urlParams = new URLSearchParams(window.location.search);
      const folderPath = urlParams.get("folderPath") || "";
      const folderName = button.getAttribute("data-folder-name");
      let folderFinal = "/media";
      if(folderPath) {
        folderFinal += `/${folderPath}`;
      }
      if(folderName) {
        folderFinal += `/${folderName}`;
      }
      const isConfirm = confirm(`Bạn có chắc muốn xóa folder: ${folderName}? Hành động này sẽ không thể khôi phục.`);
      if(isConfirm) {
        fetch(`/${pathAdmin}/file-manager/folder/delete?folderPath=${folderFinal}`, {
          method: "DELETE"
        })
          .then(res => res.json())
          .then(data => {
            if(data.code == "error") {
              notyf.error(data.message);
            }

            if(data.code == "success") {
              drawNotify("success", data.message);
              location.reload();
            }
          })
      }
    })
  })
}
// End Button Delete Folder

// Form Group File
const listFormGroupFile = document.querySelectorAll("[form-group-file]");
if(listFormGroupFile.length > 0) {
  listFormGroupFile.forEach(formGroupFile => {
    const inputFile = formGroupFile.querySelector("[input-file]");
    const previewFile = formGroupFile.querySelector("[preview-file]");

    inputFile.addEventListener("input", () => {
      const value = inputFile.value;
      previewFile.querySelector("img").src = `${domainCDN}${value}`;
    })

    // Hiển thị mặc định
    if(inputFile.value) {
      const value = inputFile.value;
      previewFile.querySelector("img").src = `${domainCDN}${value}`;
    }
  })
}
// End Form Group File

// Checkbox List
const getCheckboxList = (name) => {
  const checkboxList = document.querySelector(`[checkbox-list="${name}"]`);
  const inputList = checkboxList.querySelectorAll(`input[type="checkbox"]:checked`);
  const idList = [];
  inputList.forEach(input => {
    const id = input.value;
    if(id) {
      idList.push(id);
    }
  })
  return idList;
}
// End Checkbox List

// Get Multi File
const getMultiFile = (name) => {
  const boxMultiFile = document.querySelector(`[multi-file="${name}"]`);
  const listImage = boxMultiFile.querySelectorAll(`img[src-relative]`);
  const listLink = [];
  listImage.forEach(image => {
    const link = image.getAttribute("src-relative");
    if(link) {
      listLink.push(link);
    }
  })
  return listLink;
}
// End Get Multi File

// Option List
const getOptionList = (name) => {
  const optionList = document.querySelectorAll(`[box-option="${name}"] .option-list .option-item`);
  const dataFinal = [];

  optionList.forEach(item => {
    const label = item.querySelector(".option-label").value;
    const value = item.querySelector(".option-value").value;
    if(label && value) {
      dataFinal.push({
        label: label,
        value: value
      });
    }
  })
  
  return dataFinal;
}
// End Option List

// Article Create Form
const articleCreateForm = document.querySelector("#articleCreateForm");
if(articleCreateForm) {
  const validation = new JustValidate('#articleCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên bài viết!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const category = getCheckboxList("category");
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const description = tinymce.get("description").getContent();
      const content = tinymce.get("content").getContent();

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("category", JSON.stringify(category));
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);
      formData.append("content", content);
      
      fetch(`/${pathAdmin}/article/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Article Create Form

// Article Edit Form
const articleEditForm = document.querySelector("#articleEditForm");
if(articleEditForm) {
  const validation = new JustValidate('#articleEditForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên bài viết!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const category = getCheckboxList("category");
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const description = tinymce.get("description").getContent();
      const content = tinymce.get("content").getContent();

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("category", JSON.stringify(category));
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);
      formData.append("content", content);
      
      fetch(`/${pathAdmin}/article/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Article Edit Form

// Role Create Form
const roleCreateForm = document.querySelector("#roleCreateForm");
if(roleCreateForm) {
  const validation = new JustValidate('#roleCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên nhóm quyền!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const description = event.target.description.value;
      const permissions = getCheckboxList("permissions");
      const status = event.target.status.value;

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("description", description);
      formData.append("permissions", JSON.stringify(permissions));
      formData.append("status", status);
      
      fetch(`/${pathAdmin}/role/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Role Create Form

// Role Edit Form
const roleEditForm = document.querySelector("#roleEditForm");
if(roleEditForm) {
  const validation = new JustValidate('#roleEditForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên nhóm quyền!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const description = event.target.description.value;
      const permissions = getCheckboxList("permissions");
      const status = event.target.status.value;

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("description", description);
      formData.append("permissions", JSON.stringify(permissions));
      formData.append("status", status);
      
      fetch(`/${pathAdmin}/role/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Role Edit Form

// Account Admin Create Form
const accountAdminCreateForm = document.querySelector("#accountAdminCreateForm");
if(accountAdminCreateForm) {
  const validation = new JustValidate('#accountAdminCreateForm');

  validation
    .addField('#fullName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập họ tên!'
      },
      {
        rule: 'minLength',
        value: 5,
        errorMessage: 'Họ tên phải có ít nhất 5 ký tự!',
      },
      {
        rule: 'maxLength',
        value: 50,
        errorMessage: 'Họ tên không được vượt quá 50 ký tự!',
      },
    ])
    .addField('#email', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập email của bạn!',
      },
      {
        rule: 'email',
        errorMessage: 'Email không đúng định dạng!',
      },
    ])
    .addField('#password', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập mật khẩu!',
      },
      {
        validator: (value) => value.length >= 8,
        errorMessage: 'Mật khẩu phải chứa ít nhất 8 ký tự!',
      },
      {
        validator: (value) => /[A-Z]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ cái in hoa!',
      },
      {
        validator: (value) => /[a-z]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ cái thường!',
      },
      {
        validator: (value) => /\d/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ số!',
      },
      {
        validator: (value) => /[@$!%*?&]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một ký tự đặc biệt!',
      },
    ])
    .onSuccess((event) => {
      const fullName = event.target.fullName.value;
      const email = event.target.email.value;
      const password = event.target.password.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const roles = getCheckboxList("roles");

      // Tạo FormData
      const formData = new FormData();
      formData.append("fullName", fullName);
      formData.append("email", email);
      formData.append("password", password);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("roles", JSON.stringify(roles));
      
      fetch(`/${pathAdmin}/account-admin/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Account Admin Create Form

// Account Admin Edit Form
const accountAdminEditForm = document.querySelector("#accountAdminEditForm");
if(accountAdminEditForm) {
  const validation = new JustValidate('#accountAdminEditForm');

  validation
    .addField('#fullName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập họ tên!'
      },
      {
        rule: 'minLength',
        value: 5,
        errorMessage: 'Họ tên phải có ít nhất 5 ký tự!',
      },
      {
        rule: 'maxLength',
        value: 50,
        errorMessage: 'Họ tên không được vượt quá 50 ký tự!',
      },
    ])
    .addField('#email', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập email của bạn!',
      },
      {
        rule: 'email',
        errorMessage: 'Email không đúng định dạng!',
      },
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const fullName = event.target.fullName.value;
      const email = event.target.email.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const roles = getCheckboxList("roles");

      // Tạo FormData
      const formData = new FormData();
      formData.append("fullName", fullName);
      formData.append("email", email);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("roles", JSON.stringify(roles));
      
      fetch(`/${pathAdmin}/account-admin/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Account Admin Edit Form

// Account Admin Change Password Form
const accountAdminChangePasswordForm = document.querySelector("#accountAdminChangePasswordForm");
if(accountAdminChangePasswordForm) {
  const validation = new JustValidate('#accountAdminChangePasswordForm');

  validation
    .addField('#password', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập mật khẩu!',
      },
      {
        validator: (value) => value.length >= 8,
        errorMessage: 'Mật khẩu phải chứa ít nhất 8 ký tự!',
      },
      {
        validator: (value) => /[A-Z]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ cái in hoa!',
      },
      {
        validator: (value) => /[a-z]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ cái thường!',
      },
      {
        validator: (value) => /\d/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một chữ số!',
      },
      {
        validator: (value) => /[@$!%*?&]/.test(value),
        errorMessage: 'Mật khẩu phải chứa ít nhất một ký tự đặc biệt!',
      },
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const password = event.target.password.value;

      // Tạo FormData
      const formData = new FormData();
      formData.append("password", password);
      
      fetch(`/${pathAdmin}/account-admin/change-password/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Account Admin Change Password Form

// Account Login Form
const accountLoginForm = document.querySelector("#accountLoginForm");
if(accountLoginForm) {
  const validation = new JustValidate('#accountLoginForm');

  validation
    .addField('#email', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập email của bạn!',
      },
      {
        rule: 'email',
        errorMessage: 'Email không đúng định dạng!',
      },
    ])
    .addField('#password', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập mật khẩu!',
      }
    ])
    .onSuccess((event) => {
      const email = event.target.email.value;
      const password = event.target.password.value;
      const rememberPassword = event.target.rememberPassword.checked;

      // Tạo FormData
      const formData = new FormData();
      formData.append("email", email);
      formData.append("password", password);
      formData.append("rememberPassword", rememberPassword);
      
      fetch(`/${pathAdmin}/account/login`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.href = `/${pathAdmin}/dashboard`;
          }
        })
    })
  ;
}
// End Account Login Form

// // Filter Start Date
// const filterStartDate = document.querySelector("[filter-start-date]");
// if(filterStartDate) {
//   const url = new URL(window.location.href);

//   // Lắng nghe thay đổi lựa chọn
//   filterStartDate.addEventListener("change", () => {
//     const value = filterStartDate.value;
//     if(value) {
//       url.searchParams.set("startDate", value);
//     } else {
//       url.searchParams.delete("startDate");
//     }

//     window.location.href = url.href;
//   })

//   // Hiển thị lựa chọn mặc định
//   const valueCurrent = url.searchParams.get("startDate");
//   if(valueCurrent) {
//     filterStartDate.value = valueCurrent;
//   }
// }
// // End Filter Start Date

// // Filter End Date
// const filterEndDate = document.querySelector("[filter-end-date]");
// if(filterEndDate) {
//   const url = new URL(window.location.href);

//   // Lắng nghe thay đổi lựa chọn
//   filterEndDate.addEventListener("change", () => {
//     const value = filterEndDate.value;
//     if(value) {
//       url.searchParams.set("endDate", value);
//     } else {
//       url.searchParams.delete("endDate");
//     }

//     window.location.href = url.href;
//   })

//   // Hiển thị lựa chọn mặc định
//   const valueCurrent = url.searchParams.get("endDate");
//   if(valueCurrent) {
//     filterEndDate.value = valueCurrent;
//   }
// }
// // End Filter End Date

// // Filter Reset
// const filterReset = document.querySelector("[filter-reset]");
// if(filterReset) {
//   const url = new URL(window.location.href);

//   filterReset.addEventListener("click", () => {
//     url.search = "";
//     window.location.href = url.href;
//   })
// }
// // End Filter Reset

// Product Create Category Form
const productCreateCategoryForm = document.querySelector("#productCreateCategoryForm");
if(productCreateCategoryForm) {
  const validation = new JustValidate('#productCreateCategoryForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên danh mục!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const parent = event.target.parent.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const description = tinymce.get("description").getContent();

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("parent", parent);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);
      
      fetch(`/${pathAdmin}/product/category/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Product Create Category Form

// productEditCategoryForm
const productEditCategoryForm = document.querySelector("#productEditCategoryForm");
if(productEditCategoryForm) {
  const validator = new JustValidate('#productEditCategoryForm');

  validator
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên danh mục!',
      },
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!',
      },
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const parent = event.target.parent.value;
      const status = event.target.status.value;
      const avatar = event.target.avatar.value;
      const description = tinymce.get("description").getContent();

      // Tạo formData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("parent", parent);
      formData.append("status", status);
      formData.append("avatar", avatar);
      formData.append("description", description);

      fetch(`/${pathAdmin}/product/category/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    });
}
// End productEditCategoryForm

// Product Create Form
const productCreateForm = document.querySelector("#productCreateForm");
if(productCreateForm) {
  const validation = new JustValidate('#productCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên sản phẩm!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const position = event.target.position.value;
      const status = event.target.status.value;
      const category = getCheckboxList("category");
      const description = tinymce.get("description").getContent();
      const content = tinymce.get("content").getContent();
      const images = getMultiFile("images");
      const priceOld = event.target.priceOld.value;
      const priceNew = event.target.priceNew.value;
      const priceWholeSale = event.target.priceWholeSale.value;
      const attributes = getCheckboxList("attributes");
      const stock = event.target.stock.value;

      // variants
      const variants = [];
      const listTr = document.querySelectorAll("[variant-table] tbody tr");
      listTr.forEach(tr => {
        const status = tr.querySelector("input.form-check-input").checked;
        let attributeValue = JSON.parse(tr.querySelector("[attribute-value]").value);

        // Cập nhật lại Label nếu người dùng có sửa input (Color)
        const labelInputs = tr.querySelectorAll(`input[name="variant_label_edit"]`);
        labelInputs.forEach(input => {
          const index = parseInt(input.getAttribute("data-attr-index"));
          const newLabel = input.value;
          // Cập nhật label tại vị trí index trong attributeValue array
          if(attributeValue[index] && newLabel) {
            attributeValue[index].label = newLabel;
          }
        });

        let priceWholeSale = tr.querySelector("[price-whole-sale]").value;
        if(priceWholeSale) {
          priceWholeSale = parseInt(priceWholeSale);
        } else {
          priceWholeSale = 0;
        }
        let priceOld = tr.querySelector("[price-old]").value;
        if(priceOld) {
          priceOld = parseInt(priceOld);
        }
        let priceNew = tr.querySelector("[price-new]").value;
        if(priceNew) {
          priceNew = parseInt(priceNew);
        } else {
          priceNew = priceOld;
        }
        let stock = tr.querySelector("[stock]").value;
        if(stock) {
          stock = parseInt(stock);
        } else {
          stock = 0;
        }

        variants.push({
          status: status,
          attributeValue: attributeValue,
          priceWholeSale: priceWholeSale,
          priceOld: priceOld,
          priceNew: priceNew,
          stock: stock
        });
      })
      // End variants

      // tags
      const selectTag = document.querySelector(`select[name="tags"]`);
      const tags = Array.from(selectTag.selectedOptions).map(option => option.value);
      // End tags

      // boughtTogether
      const selectBoughtTogether = document.querySelector(`select[name="boughtTogether"]`);
      const boughtTogether = Array.from(selectBoughtTogether.selectedOptions).map(option => option.value);
      // End boughtTogether

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("position", position);
      formData.append("status", status);
      formData.append("category", JSON.stringify(category));
      formData.append("description", description);
      formData.append("content", content);
      formData.append("images", JSON.stringify(images));
      formData.append("priceWholeSale", priceWholeSale);
      formData.append("priceOld", priceOld);
      formData.append("priceNew", priceNew);
      formData.append("stock", stock);
      const inventoryType = event.target.inventoryType ? event.target.inventoryType.value : "quantity";
      const purchasePrice = event.target.purchasePrice ? event.target.purchasePrice.value : 0;
      const warrantyMonths = event.target.warrantyMonths ? event.target.warrantyMonths.value : 12;
      formData.append("inventoryType", inventoryType);
      formData.append("purchasePrice", purchasePrice);
      formData.append("warrantyMonths", warrantyMonths);
      formData.append("attributes", JSON.stringify(attributes));
      formData.append("variants", JSON.stringify(variants));
      formData.append("tags", JSON.stringify(tags));
      formData.append("boughtTogether", JSON.stringify(boughtTogether));

      console.log(variants);
      
      fetch(`/${pathAdmin}/product/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Product Create Form

// Product Edit Form
const productEditForm = document.querySelector("#productEditForm");
if(productEditForm) {
  const validation = new JustValidate('#productEditForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên sản phẩm!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const position = event.target.position.value;
      const status = event.target.status.value;
      const category = getCheckboxList("category");
      const description = tinymce.get("description").getContent();
      const content = tinymce.get("content").getContent();
      const images = getMultiFile("images");
      const priceWholeSale = event.target.priceWholeSale.value;
      const priceOld = event.target.priceOld.value;
      const priceNew = event.target.priceNew.value;
      const stock = event.target.stock.value;
      const attributes = getCheckboxList("attributes");

      // variants
      const variants = [];
      const listTr = document.querySelectorAll("[variant-table] tbody tr");
      listTr.forEach(tr => {
        const status = tr.querySelector("input.form-check-input").checked;
        const attributeValue = JSON.parse(tr.querySelector("[attribute-value]").value);

        const labelInputs = tr.querySelectorAll(`input[name="variant_label_edit"]`);
        labelInputs.forEach(input => {
          const index = parseInt(input.getAttribute("data-attr-index"));
          const newLabel = input.value;
          if(attributeValue[index] && newLabel) {
            attributeValue[index].label = newLabel;
          }
        });

        let priceWholeSale = tr.querySelector("[price-whole-sale]").value;
        if(priceWholeSale) {
          priceWholeSale = parseInt(priceWholeSale);
        } else {
          priceWholeSale = 0;
        }
        let priceOld = tr.querySelector("[price-old]").value;
        if(priceOld) {
          priceOld = parseInt(priceOld);
        }
        let priceNew = tr.querySelector("[price-new]").value;
        if(priceNew) {
          priceNew = parseInt(priceNew);
        } else {
          priceNew = priceOld;
        }
        let stock = tr.querySelector("[stock]").value;
        if(stock) {
          stock = parseInt(stock);
        } else {
          stock = 0;
        }
        variants.push({
          status: status,
          attributeValue: attributeValue,
          priceWholeSale: priceWholeSale,
          priceOld: priceOld,
          priceNew: priceNew,
          stock: stock,
        });
      })
      // End variants

      // tags
      const selectTag = document.querySelector(`select[name="tags"]`);
      const tags = Array.from(selectTag.selectedOptions).map(option => option.value);
      // End tags

      // boughtTogether
      const selectBoughtTogether = document.querySelector(`select[name="boughtTogether"]`);
      const boughtTogether = Array.from(selectBoughtTogether.selectedOptions).map(option => option.value);
      // End boughtTogether

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("slug", slug);
      formData.append("position", position);
      formData.append("status", status);
      formData.append("category", JSON.stringify(category));
      formData.append("description", description);
      formData.append("content", content);
      formData.append("images", JSON.stringify(images));
      formData.append("priceWholeSale", priceWholeSale);
      formData.append("priceOld", priceOld);
      formData.append("priceNew", priceNew);
      formData.append("stock", stock);
      const inventoryType = event.target.inventoryType ? event.target.inventoryType.value : "quantity";
      const purchasePrice = event.target.purchasePrice ? event.target.purchasePrice.value : 0;
      const warrantyMonths = event.target.warrantyMonths ? event.target.warrantyMonths.value : 12;
      formData.append("inventoryType", inventoryType);
      formData.append("purchasePrice", purchasePrice);
      formData.append("warrantyMonths", warrantyMonths);
      formData.append("attributes", JSON.stringify(attributes));
      formData.append("variants", JSON.stringify(variants));
      formData.append("tags", JSON.stringify(tags));
      formData.append("boughtTogether", JSON.stringify(boughtTogether));
      
      fetch(`/${pathAdmin}/product/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Product Edit Form

// Checkbox Multi
const listCheckboxInput = document.querySelectorAll(".checkbox-input");
if(listCheckboxInput.length > 0) {
  const inputCheckboxAll = document.querySelector(".checkbox-all");

  inputCheckboxAll.addEventListener("change", () => {
    listCheckboxInput.forEach(input => {
      input.checked = inputCheckboxAll.checked;
    })
  })

  listCheckboxInput.forEach(input => {
    input.addEventListener("change", () => {
      const listCheckboxInputChecked = document.querySelectorAll(".checkbox-input:checked");
      if(listCheckboxInputChecked.length == listCheckboxInput.length) {
        inputCheckboxAll.checked = true;
      } else {
        inputCheckboxAll.checked = false;
      }
    })
  })
}
// End Checkbox Multi

// Button Copy Multi
const buttonCopyMulti = document.querySelector("[button-copy-multi]");
if(buttonCopyMulti) {
  buttonCopyMulti.addEventListener("click", () => {
    const listCheckboxInputChecked = document.querySelectorAll(".checkbox-input:checked");
    const listLink = [];
    listCheckboxInputChecked.forEach(input => {
      listLink.push(input.value);
    })
    // Copy to clipboard
    navigator.clipboard.writeText(JSON.stringify(listLink));
    notyf.success("Đã copy!");
  })
}
// End Button Copy Multi

// Button Paste
const listButtonPaste = document.querySelectorAll("[button-paste]");
if(listButtonPaste) {
  listButtonPaste.forEach(buttonPaste => {
    // Lấy phần tử chứa danh sách hình ảnh, 
    // dùng closest để tìm phần tử cha gần nhất có class là form-multi-file,
    // rồi từ đó tìm đến inner-list-image
    // Làm như vậy để hỗ trợ nhiều form-multi-file trên cùng một trang
    const elementListImage = buttonPaste.closest(".form-multi-file").querySelector(".inner-list-image");

    buttonPaste.addEventListener("click", async () => {
      const listLinkJson = await navigator.clipboard.readText();
      const listLink = JSON.parse(listLinkJson);
      for (const link of listLink) {
        // Thêm vào danh sách hình ảnh, insertAdjacentHTML để không bị mất sự kiện, beforeend để thêm vào cuối
        elementListImage.insertAdjacentHTML("beforeend", `
          <div class="inner-image">
            <img src="${domainCDN}${link}" alt="" src-relative="${link}">
            <span class="inner-remove">x</span>
          </div>
        `);
        // Gửi thuộc tính src-relative lên BE để dễ dàng lưu trữ
      }
    })

    // Khởi tạo sortable, sắp xếp lại hình ảnh khi kéo thả
    new Sortable(elementListImage, {
      animation: 150
    });
  })
}
// End Button Paste

// Button Remove Image
const listElementListImage = document.querySelectorAll(".form-multi-file .inner-list-image");
if(listElementListImage.length > 0) {
  listElementListImage.forEach(elementListImage => {
    elementListImage.addEventListener("click", (event) => {
      // hàm closet tìm phần tử cha gần nhất có class là inner-remove
      if(event.target.closest(".inner-remove")) {
        // Lấy phần tử cha của nút xóa và xóa nó
        const parentItem = event.target.closest(".inner-image");
        if(parentItem) {
          parentItem.remove();
        }
      }
    })
  })
}
// End Button Remove Image

// box-option
const boxOption = document.querySelector("[box-option]");
if(boxOption) {
  const optionList = boxOption.querySelector(".option-list");
  const optionCreate = boxOption.querySelector(".option-create");

  // Tạo option
  optionCreate.addEventListener("click", () => {
    const newItem = `
      <div class="option-item">
        <span class="btn btn-secondary option-move">
          <i class="fa-solid fa-up-down-left-right"></i>
        </span>
        <input class="form-control option-label" type="text" placeholder="Nhãn">
        <input class="form-control option-value" type="text" placeholder="Giá trị">
        <span class="btn btn-danger option-remove">Xóa</span>
      </div>
    `;
    optionList.insertAdjacentHTML("beforeend", newItem);
  })

  // Xóa option
  optionList.addEventListener("click", (event) => {
    if(event.target.closest(".option-remove")) {
      const parentItem = event.target.closest(".option-item");
      if(parentItem) {
        parentItem.remove();
      }
    }
  })

  // Sắp xếp
  new Sortable(optionList, {
    animation: 150,
    handle: '.option-move',
  });
}
// End box-option

// Product Create Attribute Form
const productCreateAttributeForm = document.querySelector("#productCreateAttributeForm");
if(productCreateAttributeForm) {
  const validation = new JustValidate('#productCreateAttributeForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên thuộc tính!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const type = event.target.type.value;
      const options = getOptionList("options");

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("type", type);
      formData.append("options", JSON.stringify(options));
      
      fetch(`/${pathAdmin}/product/attribute/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Product Create Attribute Form

// Product Edit Attribute Form
const productEditAttributeForm = document.querySelector("#productEditAttributeForm");
if(productEditAttributeForm) {
  const validation = new JustValidate('#productEditAttributeForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên thuộc tính!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const type = event.target.type.value;
      const options = getOptionList("options");

      // Tạo FormData
      const formData = new FormData();
      formData.append("name", name);
      formData.append("type", type);
      formData.append("options", JSON.stringify(options));
      
      fetch(`/${pathAdmin}/product/attribute/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Product Edit Attribute Form

// button-render-variant (Chọn giá trị thành phần từng thuộc tính giống shop-thanhtien)
const generateVariants = (attributes) => {
  if (!attributes.length) return [];
  // Bước 1: Lấy ra danh sách các lựa chọn (options) đã chọn cho từng thuộc tính
  const optionList = attributes.map((attribute, attrIdx) =>
    (attribute.options || []).map(option => ({
      attrId: attribute._id,
      attrType: attribute.type,
      attrName: attribute.name,
      label: option.label,
      value: option.value,
      index: attrIdx,
    }))
  );

  if (optionList.some(opts => opts.length === 0)) return [];

  // Bước 2: Tạo ra tổ hợp các biến thể
  const variantList = optionList.reduce((a, b) => a.flatMap(x => b.map(y => [...x, y])), [[]]);

  return variantList;
};

const buttonRenderVariant = document.querySelector("[button-render-variant]");
if (buttonRenderVariant && typeof attributeList !== "undefined") {
  const attrNameKey = buttonRenderVariant.getAttribute("button-render-variant");
  const attrCheckboxWrapper = document.querySelector(`[checkbox-list="${attrNameKey}"]`);
  const selectedAttributeValuesBox = document.querySelector("#selectedAttributeValuesBox");
  const variantTable = document.querySelector("[variant-table]");

  // Map<attrId, Set<optionValue>> lưu các thành phần được chọn cho từng thuộc tính
  const pickedOptionsByAttr = new Map();

  // Khởi tạo sẵn các option đã dùng nếu đang ở trang Sửa sản phẩm (existingVariants)
  if (typeof existingVariants !== "undefined" && Array.isArray(existingVariants) && existingVariants.length > 0) {
    existingVariants.forEach((variant) => {
      (variant.attributeValue || []).forEach((av) => {
        const aid = String(av.attrId || "");
        if (!aid) return;
        if (!pickedOptionsByAttr.has(aid)) pickedOptionsByAttr.set(aid, new Set());
        if (av.value !== undefined && av.value !== null) {
          pickedOptionsByAttr.get(aid).add(String(av.value));
        }
      });
    });
  }

  // Đọc dữ liệu đang nhập trên bảng biến thể hiện tại để không bị mất giá/tồn khi chọn thêm chip
  const snapshotCurrentVariantRows = () => {
    const map = new Map();
    if (!variantTable) return map;
    variantTable.querySelectorAll("tbody tr").forEach((tr) => {
      const attrInput = tr.querySelector("[attribute-value]");
      if (!attrInput) return;
      try {
        const vals = JSON.parse(attrInput.value);
        const key = vals.map((v) => `${v.attrId}:${v.value}`).sort().join("|");
        const statusInput = tr.querySelector("input.form-check-input");
        map.set(key, {
          status: statusInput ? statusInput.checked : true,
          priceWholeSale: tr.querySelector("[price-whole-sale]")?.value ?? "",
          priceOld: tr.querySelector("[price-old]")?.value ?? "",
          priceNew: tr.querySelector("[price-new]")?.value ?? "",
          stock: tr.querySelector("[stock]")?.value ?? ""
        });
      } catch (_e) {}
    });
    return map;
  };

  const renderVariantsTable = (showMissingWarning = false) => {
    const idList = getCheckboxList(attrNameKey);
    const attributeListChecked = attributeList.filter(item => idList.includes(String(item._id)));

    if (!variantTable) return;
    const variantHead = variantTable.querySelector("thead tr");
    const variantBody = variantTable.querySelector("tbody");

    if (attributeListChecked.length === 0) {
      variantHead.innerHTML = "";
      variantBody.innerHTML = "";
      return;
    }

    // Lọc chỉ lấy các option đã được tích chọn cho từng thuộc tính
    const filteredAttributes = [];
    for (const item of attributeListChecked) {
      const aid = String(item._id);
      const pickedSet = pickedOptionsByAttr.get(aid) || new Set();
      const pickedOpts = (item.options || []).filter((o) => pickedSet.has(String(o.value)));
      if (pickedOpts.length === 0) {
        if (showMissingWarning && typeof notyf !== "undefined") {
          notyf.error(`Vui lòng chọn ít nhất 1 giá trị cho thuộc tính "${item.name}"!`);
        }
        variantHead.innerHTML = "";
        variantBody.innerHTML = `
          <tr>
            <td class="text-muted text-center py-3">
              Hãy chọn ít nhất 1 thành phần cho thuộc tính <strong>${item.name}</strong> ở phía trên để sinh biến thể.
            </td>
          </tr>
        `;
        return;
      }
      filteredAttributes.push({ ...item, options: pickedOpts });
    }

    const existingSnapshot = snapshotCurrentVariantRows();
    const variantList = generateVariants(filteredAttributes);

    // Hiển thị tiêu đề cột
    let variantHeadHTML = `<th scope="col">Trạng thái</th>`;
    filteredAttributes.forEach(item => {
      variantHeadHTML += `<th scope="col">${item.name}</th>`;
    });
    variantHeadHTML += `
      <th scope="col">Giá kênh sỉ</th>
      <th scope="col">Giá kênh lẻ (cũ)</th>
      <th scope="col">Giá kênh lẻ (mới)</th>
      <th scope="col">Còn lại</th>
    `;
    variantHead.innerHTML = variantHeadHTML;

    // Hiển thị các hàng
    const defaultWholeSale = document.querySelector(`[name="priceWholeSale"]`)?.value || "";
    const defaultPriceOld = document.querySelector(`[name="priceOld"]`)?.value || "";
    const defaultPriceNew = document.querySelector(`[name="priceNew"]`)?.value || "";
    let variantBodyHTML = "";

    variantList.forEach(variant => {
      const key = variant.map((v) => `${v.attrId}:${v.value}`).sort().join("|");
      const prev = existingSnapshot.get(key);
      const checkedAttr = prev ? (prev.status ? "checked" : "") : "checked";
      const valWholeSale = prev ? prev.priceWholeSale : defaultWholeSale;
      const valOld = prev ? prev.priceOld : defaultPriceOld;
      const valNew = prev ? prev.priceNew : defaultPriceNew;
      const valStock = prev ? prev.stock : "";

      const variantJSON = JSON.stringify(variant).replaceAll(`"`, `&quot;`);
      let tr = "<tr>";
      tr += `
        <td>
          <div class="form-check form-switch form-switch-success">
            <input class="form-check-input" type="checkbox" ${checkedAttr}>
          </div>
          <input class="d-none" attribute-value value="${variantJSON}" />
        </td>
      `;
      variant.forEach(item => {
        if (item.attrName === "Color" || item.attrName === "Màu sắc" || item.attrType === "color") {
          tr += `
            <td>
              <input
                type="text"
                class="form-control"
                value="${String(item.label).replaceAll('"', '&quot;')}"
                name="variant_label_edit"
                data-attr-index="${item.index}"
                data-attr-name="${item.attrName}"
              >
            </td>
          `;
        } else {
          tr += `<td>${item.label}</td>`;
        }
      });
      tr += `
        <td>
          <input class="form-control" type="number" value="${valWholeSale}" price-whole-sale>
        </td>
        <td>
          <input class="form-control" type="number" value="${valOld}" price-old>
        </td>
        <td>
          <input class="form-control" type="number" value="${valNew}" price-new>
        </td>
        <td>
          <input class="form-control" type="number" value="${valStock}" stock>
        </td>
      `;
      tr += "</tr>";
      variantBodyHTML += tr;
    });
    variantBody.innerHTML = variantBodyHTML;
  };

  const renderAttributeValuePickers = () => {
    if (!selectedAttributeValuesBox) return;
    const idList = getCheckboxList(attrNameKey);
    const selectedAttrs = attributeList.filter((item) => idList.includes(String(item._id)));

    if (!selectedAttrs.length) {
      selectedAttributeValuesBox.innerHTML = `
        <div class="p-2 bg-light border rounded small text-muted">
          Tích chọn thuộc tính phía trên, sau đó chọn đúng các giá trị cần thiết để chỉ sinh ra các biến thể mong muốn.
        </div>
      `;
      return;
    }

    selectedAttributeValuesBox.innerHTML = selectedAttrs
      .map((attr) => {
        const attrId = String(attr._id);
        if (!pickedOptionsByAttr.has(attrId)) {
          pickedOptionsByAttr.set(attrId, new Set());
        }
        const pickedSet = pickedOptionsByAttr.get(attrId);
        const options = attr.options || [];

        const chipsHtml = options
          .map((opt) => {
            const optVal = String(opt.value);
            const isPicked = pickedSet.has(optVal);
            return `
              <button type="button"
                class="btn btn-sm ${isPicked ? "btn-primary fw-semibold" : "btn-outline-secondary"} attr-val-chip"
                data-attr-id="${attrId}"
                data-opt-value="${optVal.replaceAll('"', "&quot;")}">
                ${isPicked ? '<i class="fa-solid fa-check me-1"></i>' : ""}${opt.label}
              </button>
            `;
          })
          .join("");

        return `
          <div class="card border border-primary-subtle mb-2" data-picker-attr-id="${attrId}">
            <div class="card-header bg-primary-subtle py-1 px-2 d-flex justify-content-between align-items-center flex-wrap gap-1">
              <span class="small fw-bold text-primary">
                Chọn thành phần cho "${attr.name}" (${pickedSet.size}/${options.length}):
              </span>
              <div class="d-flex gap-2">
                <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none btn-pick-all-opts" data-attr-id="${attrId}">[Chọn hết]</button>
                <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none text-danger btn-clear-all-opts" data-attr-id="${attrId}">[Bỏ hết]</button>
              </div>
            </div>
            <div class="card-body p-2">
              <div class="d-flex flex-wrap gap-1 mb-2">
                ${chipsHtml || '<span class="text-muted small">Chưa có giá trị nào.</span>'}
              </div>
              <div class="input-group input-group-sm" style="max-width: 460px;">
                <input type="text" class="form-control quick-add-opt-input" data-attr-id="${attrId}" placeholder="Chưa có giá trị cần dùng? Nhập thêm nhanh...">
                <button type="button" class="btn btn-outline-primary btn-quick-add-opt" data-attr-id="${attrId}">
                  <i class="fa-solid fa-plus me-1"></i>Thêm giá trị
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    // Bấm chọn/bỏ từng thành phần
    selectedAttributeValuesBox.querySelectorAll(".attr-val-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const attrId = btn.dataset.attrId;
        const optVal = btn.dataset.optValue;
        const set = pickedOptionsByAttr.get(attrId) || new Set();
        if (set.has(optVal)) set.delete(optVal);
        else set.add(optVal);
        pickedOptionsByAttr.set(attrId, set);
        renderAttributeValuePickers();
        renderVariantsTable(false);
      });
    });

    // Chọn tất cả
    selectedAttributeValuesBox.querySelectorAll(".btn-pick-all-opts").forEach((btn) => {
      btn.addEventListener("click", () => {
        const attrId = btn.dataset.attrId;
        const attr = attributeList.find((a) => String(a._id) === attrId);
        if (!attr) return;
        pickedOptionsByAttr.set(attrId, new Set((attr.options || []).map((o) => String(o.value))));
        renderAttributeValuePickers();
        renderVariantsTable(false);
      });
    });

    // Bỏ chọn hết
    selectedAttributeValuesBox.querySelectorAll(".btn-clear-all-opts").forEach((btn) => {
      btn.addEventListener("click", () => {
        const attrId = btn.dataset.attrId;
        pickedOptionsByAttr.set(attrId, new Set());
        renderAttributeValuePickers();
        renderVariantsTable(false);
      });
    });

    // Thêm nhanh giá trị mới vào thuộc tính ngay tại trang tạo/sửa sản phẩm
    selectedAttributeValuesBox.querySelectorAll(".btn-quick-add-opt").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const attrId = btn.dataset.attrId;
        const input = selectedAttributeValuesBox.querySelector(`.quick-add-opt-input[data-attr-id="${attrId}"]`);
        const label = input?.value.trim() || "";
        if (!label) return;

        btn.disabled = true;
        try {
          const response = await fetch(`/${pathAdmin}/product/attribute/add-option/${attrId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ label })
          });
          const data = await response.json();
          if (data.code !== "success") {
            if (typeof notyf !== "undefined") notyf.error(data.message || "Không thể thêm giá trị!");
            return;
          }

          const attr = attributeList.find((a) => String(a._id) === attrId);
          if (attr && data.option) {
            attr.options = attr.options || [];
            attr.options.push(data.option);
            const set = pickedOptionsByAttr.get(attrId) || new Set();
            set.add(String(data.option.value));
            pickedOptionsByAttr.set(attrId, set);
          }
          if (typeof notyf !== "undefined") notyf.success(data.message);
          renderAttributeValuePickers();
          renderVariantsTable(false);
        } catch (_err) {
          if (typeof notyf !== "undefined") notyf.error("Lỗi kết nối khi thêm giá trị!");
        } finally {
          btn.disabled = false;
        }
      });
    });

    selectedAttributeValuesBox.querySelectorAll(".quick-add-opt-input").forEach((input) => {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const attrId = input.dataset.attrId;
          selectedAttributeValuesBox.querySelector(`.btn-quick-add-opt[data-attr-id="${attrId}"]`)?.click();
        }
      });
    });
  };

  // Khi tích / bỏ tích thuộc tính -> tự động cập nhật khung chọn thành phần
  if (attrCheckboxWrapper) {
    attrCheckboxWrapper.addEventListener("change", (e) => {
      if (e.target && e.target.matches('input[type="checkbox"]')) {
        renderAttributeValuePickers();
        renderVariantsTable(false);
      }
    });
  }

  // Nút "Tạo biến thể" giữ nguyên cho phép bấm sinh / làm mới lại bảng biến thể
  buttonRenderVariant.addEventListener("click", () => {
    renderAttributeValuePickers();
    renderVariantsTable(true);
  });

  // Hiển thị ngay khung chọn thành phần lúc tải trang
  renderAttributeValuePickers();

  // Tự động đồng bộ Giá kênh sỉ / Giá lẻ cũ / Giá lẻ mới từ ô giá sản phẩm xuống toàn bộ biến thể
  const priceSyncPairs = [
    { parentId: "priceWholeSale", variantAttr: "price-whole-sale" },
    { parentId: "priceOld", variantAttr: "price-old" },
    { parentId: "priceNew", variantAttr: "price-new" }
  ];
  const syncPriceSwitch = document.querySelector("#syncPriceToVariants");
  const btnApplyPriceAll = document.querySelector("#btnApplyPriceAllVariants");

  if (variantTable) {
    // Đánh dấu sẵn các ô biến thể đang có giá riêng khác với giá cha (vd iPhone 256GB vs 512GB) để không vô tình ghi đè
    priceSyncPairs.forEach(({ parentId, variantAttr }) => {
      const parentEl = document.getElementById(parentId);
      const parentVal = Number(parentEl?.value || 0);
      variantTable.querySelectorAll(`tbody input[${variantAttr}]`).forEach((vInput) => {
        const vVal = Number(vInput.value || 0);
        if (vVal > 0 && parentVal > 0 && vVal !== parentVal) {
          vInput.dataset.manualEdited = "true";
        }
      });
    });

    // Nếu người dùng tự gõ giá riêng cho 1 biến thể -> đánh dấu để giữ giá riêng đó
    variantTable.addEventListener("input", (e) => {
      const target = e.target;
      if (target && target.matches("input[price-whole-sale], input[price-old], input[price-new]")) {
        target.dataset.manualEdited = "true";
      }
    });

    // Khi gõ giá vào ô của sản phẩm cha -> tự cập nhật đồng loạt các biến thể bên dưới
    priceSyncPairs.forEach(({ parentId, variantAttr }) => {
      const parentEl = document.getElementById(parentId);
      if (!parentEl) return;
      parentEl.addEventListener("input", () => {
        if (syncPriceSwitch && !syncPriceSwitch.checked) return;
        const val = parentEl.value;
        variantTable.querySelectorAll(`tbody input[${variantAttr}]`).forEach((vInput) => {
          if (vInput.dataset.manualEdited === "true") return;
          vInput.value = val;
        });
      });
    });

    // Nút áp dụng giá chung ghi đè toàn bộ biến thể trong 1 lần bấm
    btnApplyPriceAll?.addEventListener("click", () => {
      priceSyncPairs.forEach(({ parentId, variantAttr }) => {
        const parentEl = document.getElementById(parentId);
        if (!parentEl) return;
        const val = parentEl.value;
        variantTable.querySelectorAll(`tbody input[${variantAttr}]`).forEach((vInput) => {
          delete vInput.dataset.manualEdited;
          vInput.value = val;
        });
      });
      if (typeof notyf !== "undefined") {
        notyf.success("Đã áp dụng giá chung cho toàn bộ biến thể!");
      }
    });
  }
}
// End button-render-variant

// select-tag
const listSelectTag = document.querySelectorAll("[select-tag]");
if(listSelectTag.length > 0) {
  listSelectTag.forEach(selectTag => {
    let taggable = selectTag.getAttribute("taggable");

    new Selectr(selectTag, {
      taggable: taggable == "false" ? false : true
    });

    // Ngăn chặn sự kiện submit form
  const inputTag = selectTag.closest(".selectr-container").querySelector(".selectr-tag-input");
    if(inputTag) {
      inputTag.addEventListener("keydown", (event) => {
        if(event.key == "Enter") {
          event.preventDefault();
        }
      });
    }
  })
}
// End select-tag

// formImportExcel
const formImportExcel = document.querySelector("#formImportExcel");
if(formImportExcel) {
  const validation = new JustValidate('#formImportExcel');

  validation
    .addField('#file', [
      {
        rule: 'minFilesCount',
        value: 1,
        errorMessage: "Vui lòng chọn file CSV",
      },
      {
        rule: "files",
        value: {
          files: {
            extensions: ['csv'],
            types: ['text/csv'],
          },
        },
        errorMessage: "Vui lòng chọn đúng loại file CSV",
      },
    ])
    .onSuccess((event) => {
      const fileInput = event.target.querySelector("#file");
      const file = fileInput.files[0]; // chỉ lấy 1 file đầu tiên
      const api = formImportExcel.getAttribute("data-api");

      // Tạo FormData
      const formData = new FormData();
      formData.append("file", file);
      
      fetch(api, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End formImportExcel

// date-range
const dateRange = document.querySelector("[date-range]");
if(dateRange) {
  new DateRangePicker(dateRange, {
    format: 'dd/mm/yyyy'
  });
}
// End date-range

// Coupon Create Form
const couponCreateForm = document.querySelector("#couponCreateForm");
if(couponCreateForm) {
  const validation = new JustValidate('#couponCreateForm');

  validation
    .addField('#code', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập mã giảm giá!'
      }
    ])
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên mã giảm giá!'
      }
    ])
    .onSuccess((event) => {
      const code = event.target.code.value;
      const name = event.target.name.value;
      const typeDiscount = event.target.typeDiscount.value;
      const value = event.target.value.value;
      const minOrderValue = event.target.minOrderValue.value;
      const maxDiscountValue = event.target.maxDiscountValue.value;
      const usageLimit = event.target.usageLimit.value;
      const typeDisplay = event.target.typeDisplay.value;
      const status = event.target.status.value;
      const startDate = event.target.startDate.value;
      const endDate = event.target.endDate.value;
      const description = tinymce.get("description").getContent();

      // Tạo FormData
      const formData = new FormData();
      formData.append("code", code);
      formData.append("name", name);
      formData.append("typeDiscount", typeDiscount);
      formData.append("value", value);
      formData.append("minOrderValue", minOrderValue);
      formData.append("maxDiscountValue", maxDiscountValue);
      formData.append("usageLimit", usageLimit);
      formData.append("typeDisplay", typeDisplay);
      formData.append("status", status);
      formData.append("startDate", startDate);
      formData.append("endDate", endDate);
      formData.append("description", description);
      
      fetch(`/${pathAdmin}/coupon/create`, {
        method: "POST",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Coupon Create Form

// Coupon Edit Form
const couponEditForm = document.querySelector("#couponEditForm");
if(couponEditForm) {
  const validation = new JustValidate('#couponEditForm');

  validation
    .addField('#code', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập mã giảm giá!'
      }
    ])
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên mã giảm giá!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const code = event.target.code.value;
      const name = event.target.name.value;
      const typeDiscount = event.target.typeDiscount.value;
      const value = event.target.value.value;
      const minOrderValue = event.target.minOrderValue.value;
      const maxDiscountValue = event.target.maxDiscountValue.value;
      const usageLimit = event.target.usageLimit.value;
      const typeDisplay = event.target.typeDisplay.value;
      const status = event.target.status.value;
      const startDate = event.target.startDate.value;
      const endDate = event.target.endDate.value;
      const description = tinymce.get("description").getContent();

      // Tạo FormData
      const formData = new FormData();
      formData.append("code", code);
      formData.append("name", name);
      formData.append("typeDiscount", typeDiscount);
      formData.append("value", value);
      formData.append("minOrderValue", minOrderValue);
      formData.append("maxDiscountValue", maxDiscountValue);
      formData.append("usageLimit", usageLimit);
      formData.append("typeDisplay", typeDisplay);
      formData.append("status", status);
      formData.append("startDate", startDate);
      formData.append("endDate", endDate);
      formData.append("description", description);
      
      fetch(`/${pathAdmin}/coupon/edit/${id}`, {
        method: "PATCH",
        body: formData
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Coupon Edit Form

// format-money
const listFormatMoney = document.querySelectorAll("[format-money]");
if(listFormatMoney.length > 0) {
  listFormatMoney.forEach(input => {
    input.addEventListener("input", () => {
      let value = input.value;
      value = value.replace(/\./g, '');
      value = parseInt(value);
      const valueFomat = value.toLocaleString("vi-VN");
      input.value = valueFomat;
    })
  })
}
// End format-money

// Setting Api Shipping Form
const settingApiShippingForm = document.querySelector("#settingApiShippingForm");
if(settingApiShippingForm) {
  const validation = new JustValidate('#settingApiShippingForm');

  validation
    .onSuccess((event) => {
      const tokenGoShip = event.target.tokenGoShip.value;

      // Tạo FormData
      const dataFinal = {
        tokenGoShip: tokenGoShip
      };
      
      fetch(`/${pathAdmin}/setting/api-shipping`, {
        method: "PATCH",
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(dataFinal),
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Setting Api Shipping Form

// Setting Api Payment Form
const settingApiPaymentForm = document.querySelector("#settingApiPaymentForm");
if(settingApiPaymentForm) {
  const validation = new JustValidate('#settingApiPaymentForm');

  validation
    .onSuccess((event) => {
      const zaloPayAppId = event.target.zaloPayAppId.value;
      const zaloPayKey1 = event.target.zaloPayKey1.value;
      const zaloPayKey2 = event.target.zaloPayKey2.value;
      const zaloPayDomain = event.target.zaloPayDomain.value;
      const vnPayTmnCode = event.target.vnPayTmnCode.value;
      const vnPayHashSecret = event.target.vnPayHashSecret.value;
      const vnPayURL = event.target.vnPayURL.value;

      // Tạo dataFinal
      const dataFinal = {
        zaloPayAppId: zaloPayAppId,
        zaloPayKey1: zaloPayKey1,
        zaloPayKey2: zaloPayKey2,
        zaloPayDomain: zaloPayDomain,
        vnPayTmnCode: vnPayTmnCode,
        vnPayHashSecret: vnPayHashSecret,
        vnPayURL: vnPayURL,
      };
      
      fetch(`/${pathAdmin}/setting/api-payment`, {
        method: "PATCH",
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(dataFinal),
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Setting Api Payment Form

// Setting Api Login Social Form
const settingApiLoginSocialForm = document.querySelector("#settingApiLoginSocialForm");
if(settingApiLoginSocialForm) {
  const validation = new JustValidate('#settingApiLoginSocialForm');

  validation
    .onSuccess((event) => {
      const googleClientId = event.target.googleClientId.value;
      const googleClientSecret = event.target.googleClientSecret.value;
      const googleCallbackUrl = event.target.googleCallbackUrl.value;
      const facebookAppId = event.target.facebookAppId.value;
      const facebookAppSecret = event.target.facebookAppSecret.value;
      const facebookCallbackUrl = event.target.facebookCallbackUrl.value;

      // Tạo dataFinal
      const dataFinal = {
        googleClientId: googleClientId,
        googleClientSecret: googleClientSecret,
        googleCallbackUrl: googleCallbackUrl,
        facebookAppId: facebookAppId,
        facebookAppSecret: facebookAppSecret,
        facebookCallbackUrl: facebookCallbackUrl,
      };
      
      fetch(`/${pathAdmin}/setting/api-login-social`, {
        method: "PATCH",
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(dataFinal),
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Setting Api Login Social Form

// Setting Api App Password Form
const settingApiAppPasswordForm = document.querySelector("#settingApiAppPasswordForm");
if(settingApiAppPasswordForm) {
  const validation = new JustValidate('#settingApiAppPasswordForm');

  validation
    .onSuccess((event) => {
      const gmailUser = event.target.gmailUser.value;
      const gmailPassword = event.target.gmailPassword.value;

      // Tạo dataFinal
      const dataFinal = {
        gmailUser: gmailUser,
        gmailPassword: gmailPassword,
      };
      
      fetch(`/${pathAdmin}/setting/api-app-password`, {
        method: "PATCH",
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(dataFinal),
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Setting Api App Password Form

// Setting General Form
const settingGeneralForm = document.querySelector("#settingGeneralForm");
if(settingGeneralForm) {
  const validation = new JustValidate('#settingGeneralForm');

  validation
    .onSuccess((event) => {
      const domainWebsite = event.target.domainWebsite.value;
      const logo = event.target.logo.value;
      const favicon = event.target.favicon.value;

      // Tạo dataFinal
      const dataFinal = {
        domainWebsite: domainWebsite,
        logo: logo,
        favicon: favicon,
      };
      
      fetch(`/${pathAdmin}/setting/general`, {
        method: "PATCH",
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(dataFinal),
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Setting General Form

// Order Edit Form
const orderEditForm = document.querySelector("#orderEditForm");
if (orderEditForm) {
  const syncOrderImeiPickButtons = () => {
    const buttons = orderEditForm.querySelectorAll(".btn-pick-order-imei");
    buttons.forEach((btn) => {
      const targetIdx = btn.getAttribute("data-target-index");
      const imei = (btn.getAttribute("data-imei") || "").trim().toUpperCase();
      const inputEl = orderEditForm.querySelector(`.order-item-imei[data-item-index="${targetIdx}"]`);
      if (!inputEl) return;
      const currentList = (inputEl.value || "")
        .split(/[\n,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      if (currentList.includes(imei)) {
        btn.classList.remove("btn-outline-secondary");
        btn.classList.add("btn-primary");
      } else {
        btn.classList.remove("btn-primary");
        btn.classList.add("btn-outline-secondary");
      }
    });
  };

  syncOrderImeiPickButtons();

  orderEditForm.querySelectorAll(".order-item-imei").forEach((el) => {
    el.addEventListener("input", syncOrderImeiPickButtons);
  });

  orderEditForm.querySelectorAll(".btn-pick-order-imei").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetIdx = btn.getAttribute("data-target-index");
      const imei = (btn.getAttribute("data-imei") || "").trim().toUpperCase();
      const maxQty = parseInt(btn.getAttribute("data-max-qty") || "1", 10) || 1;
      const inputEl = orderEditForm.querySelector(`.order-item-imei[data-item-index="${targetIdx}"]`);
      if (!inputEl) return;

      let currentList = (inputEl.value || "")
        .split(/[\n,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

      if (currentList.includes(imei)) {
        currentList = currentList.filter((item) => item !== imei);
      } else {
        if (currentList.length >= maxQty) {
          notyf.error(`Dòng sản phẩm này chỉ cần tối đa ${maxQty} mã IMEI!`);
          return;
        }
        currentList.push(imei);
      }

      inputEl.value = currentList.join("\n");
      syncOrderImeiPickButtons();
    });
  });

  const validation = new JustValidate('#orderEditForm');

  validation
    .onSuccess((event) => {
      const id = event.target.id.value;
      const orderStatus = event.target.orderStatus.value;
      const paymentStatus = event.target.paymentStatus.value;
      const note = event.target.note.value;

      const imeiInputs = orderEditForm.querySelectorAll(".order-item-imei");
      const itemIdentifiers = Array.from(imeiInputs).map((el) => el.value || "");
      const returnItemStatusEl = orderEditForm.querySelector("#inlineReturnItemStatus");
      const returnReasonEl = orderEditForm.querySelector("#inlineReturnReason");

      const data = {
        orderStatus: orderStatus,
        paymentStatus: paymentStatus,
        note: note,
        itemIdentifiers: itemIdentifiers,
        returnItemStatus: returnItemStatusEl ? returnItemStatusEl.value : "available",
        returnReason: returnReasonEl ? returnReasonEl.value : ""
      };

      fetch(`/${pathAdmin}/order/edit/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
      })
        .then(res => res.json())
        .then(data => {
          if (data.code === "error") {
            notyf.error(data.message);
          }

          if (data.code === "success") {
            drawNotify("success", data.message);
            window.location.reload();
          }
        })
        .catch(() => {
          notyf.error("Có lỗi xảy ra, vui lòng thử lại!");
        });
    });
}
// End Order Edit Form

// Product Edit SEO Form
const productEditSeoForm = document.querySelector("#productEditSeoForm");
if (productEditSeoForm) {
  const validation = new JustValidate("#productEditSeoForm");
  
  validation
    .addField("#seoTitle", [
      {
        rule: "maxLength",
        value: 60,
        errorMessage: "SEO Title tối đa 60 ký tự!",
      },
    ])
    .addField("#seoDescription", [
      {
        rule: "maxLength",
        value: 160,
        errorMessage: "SEO Description tối đa 160 ký tự!",
      },
    ])
    .addField("#seoOgTitle", [
      {
        rule: "maxLength",
        value: 95,
        errorMessage: "OG Title tối đa 95 ký tự!",
      },
    ])
    .addField("#seoOgDescription", [
      {
        rule: "maxLength",
        value: 200,
        errorMessage: "OG Description tối đa 200 ký tự!",
      },
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      // SEO cơ bản
      const seoTitle = event.target.seoTitle.value;
      const seoDescription = event.target.seoDescription.value;
      const selectSeoKeywords = document.querySelector("select[name='seoKeywords']"); // Lấy SEO Keywords
      const seoKeywords = Array.from(selectSeoKeywords.selectedOptions).map(opt => opt.value);

      // Robots
      const seoRobotsIndex = event.target.seoRobotsIndex.checked;
      const seoRobotsFollow = event.target.seoRobotsFollow.checked;
      
      // Open Graph
      const seoOgTitle = event.target.seoOgTitle.value;
      const seoOgImage = event.target.seoOgImage.value;
      const seoOgDescription = event.target.seoOgDescription.value;
      
      // Tạo FormData
      const formData = new FormData();
      formData.append("seoTitle", seoTitle);
      formData.append("seoDescription", seoDescription);
      formData.append("seoKeywords", JSON.stringify(seoKeywords));
      formData.append("seoRobotsIndex", seoRobotsIndex);
      formData.append("seoRobotsFollow", seoRobotsFollow);
      formData.append("seoOgTitle", seoOgTitle);
      formData.append("seoOgImage", seoOgImage);
      formData.append("seoOgDescription", seoOgDescription);

      fetch(`/${pathAdmin}/product/edit-seo/${id}`, {
        method: "PATCH",
        body: formData,
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.code === "error") {
            notyf.error(data.message);
          }

          if (data.code === "success") {
            drawNotify("success", data.message);
            window.location.reload();
          }
        })
        .catch(() => {
          notyf.error("Có lỗi xảy ra, vui lòng thử lại!");
        });
    });
}
// End Product Edit SEO Form


// Block Create Form
const blockCreateForm = document.querySelector("#blockCreateForm");
if(blockCreateForm) {
  const validation = new JustValidate('#blockCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên block!'
      }
    ])
    .addField('#fileName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng chọn file giao diện!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const fileName = event.target.fileName.value;
      const status = event.target.status.value;

      // Trường data
      let dataObject = {};
      try {
        dataObject = window.blockJsonEditor.get();
      } catch (error) {
        notyf.error("Dữ liệu JSON không hợp lệ!");
        return;
      }
      // Hết Trường data

      const dataFinal = {
        name: name,
        fileName: fileName,
        status: status,
        data: dataObject
      };
      
      fetch(`/${pathAdmin}/block/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(dataFinal)
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Block Create Form


// Block Edit Form
const blockEditForm = document.querySelector("#blockEditForm");
if(blockEditForm) {
  const validation = new JustValidate('#blockEditForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên block!'
      }
    ])
    .addField('#fileName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng chọn file giao diện!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const fileName = event.target.fileName.value;
      const status = event.target.status.value;

      // Trường data
      let dataObject = {};
      try {
        dataObject = window.blockJsonEditor.get();
      } catch (error) {
        notyf.error("Dữ liệu JSON không hợp lệ!");
        return;
      }
      // Hết Trường data

      const dataFinal = {
        name: name,
        fileName: fileName,
        status: status,
        data: dataObject
      };
      
      fetch(`/${pathAdmin}/block/edit/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(dataFinal)
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Block Edit Form

// Block Drag and Drop
const blockSource = document.querySelector("#blockSource");
const blockTarget = document.querySelector("#blockTarget");
if(blockSource && blockTarget) {
  new Sortable(blockSource, {
    group: {
      name: 'blocks',
      pull: 'clone',
      put: false
    },
    animation: 150,
    sort: false
  });

  new Sortable(blockTarget, {
    group: 'blocks',
    animation: 150,
    onAdd: (event) => {
      const item = event.item;

      const buttonRemove = item.querySelector(".button-remove");
      buttonRemove.classList.remove("d-none");
      buttonRemove.addEventListener("click", () => {
        item.remove(); // Xóa phần tử
      })
    }
  });

  // Xóa được các item mặc định
  document.querySelectorAll("#blockTarget .list-group-item").forEach(item => {
    const buttonRemove = item.querySelector(".button-remove");
    buttonRemove.addEventListener("click", () => {
      item.remove();
    })
  });
}
// End Block Drag and Drop

// Template Create Form
const templateCreateForm = document.querySelector("#templateCreateForm");
if(templateCreateForm) {
  const validation = new JustValidate('#templateCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên giao diện!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn áp dụng giao diện!'
      }
    ])
    .onSuccess((event) => {
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const status = event.target.status.value;
      const blocks = [];

      const blockItems = document.querySelectorAll("#blockTarget .list-group-item");
      blockItems.forEach((item, index) => {
        const blockId = item.getAttribute("data-id");
        blocks.push({
          blockId: blockId,
          position: index
        });
      });

      const dataFinal = {
        name: name,
        slug: slug,
        blocks: blocks,
        status: status
      };
      
      fetch(`/${pathAdmin}/template/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(dataFinal)
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            drawNotify("success", data.message);
            location.reload();
          }
        })
    })
  ;
}
// End Template Create Form

// Template Edit Form
const templateEditForm = document.querySelector("#templateEditForm");
if(templateEditForm) {
  const validation = new JustValidate('#templateEditForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên giao diện!'
      }
    ])
    .addField('#slug', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập đường dẫn áp dụng giao diện!'
      }
    ])
    .onSuccess((event) => {
      const id = event.target.id.value;
      const name = event.target.name.value;
      const slug = event.target.slug.value;
      const status = event.target.status.value;
      const blocks = [];

      const blockItems = document.querySelectorAll("#blockTarget .list-group-item");
      blockItems.forEach((item, index) => {
        const blockId = item.getAttribute("data-id");
        blocks.push({
          blockId: blockId,
          position: index
        });
      });

      const dataFinal = {
        name: name,
        slug: slug,
        blocks: blocks,
        status: status
      };
      
      fetch(`/${pathAdmin}/template/edit/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(dataFinal)
      })
        .then(res => res.json())
        .then(data => {
          if(data.code == "error") {
            notyf.error(data.message);
          }

          if(data.code == "success") {
            notyf.success(data.message);
          }
        })
    })
  ;
}
// End Template Edit Form

// Supplier Create Form
const supplierCreateForm = document.querySelector("#supplierCreateForm");
if (supplierCreateForm) {
  const validation = new JustValidate('#supplierCreateForm');

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên nhà cung cấp!'
      }
    ])
    .addField('#phone', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập số điện thoại!'
      }
    ])
    .onSuccess(async (event) => {
      const formData = new FormData(event.target);
      const dataFinal = Object.fromEntries(formData.entries());

      try {
        const response = await fetch(`/${pathAdmin}/supplier/create`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(dataFinal)
        });
        const data = await response.json();

        if (data.code === "error") {
          notyf.error(data.message);
        } else if (data.code === "success") {
          drawNotify("success", data.message);
          location.reload();
        }
      } catch (err) {
        notyf.error("Lỗi kết nối máy chủ!");
      }
    });
}
// End Supplier Create Form

// Supplier Edit Form
const supplierEditForm = document.querySelector("#supplierEditForm");
if (supplierEditForm) {
  const validation = new JustValidate('#supplierEditForm');
  const id = supplierEditForm.getAttribute("data-id");

  validation
    .addField('#name', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập tên nhà cung cấp!'
      }
    ])
    .addField('#phone', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập số điện thoại!'
      }
    ])
    .onSuccess(async (event) => {
      const formData = new FormData(event.target);
      const dataFinal = Object.fromEntries(formData.entries());

      try {
        const response = await fetch(`/${pathAdmin}/supplier/edit/${id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(dataFinal)
        });
        const data = await response.json();

        if (data.code === "error") {
          notyf.error(data.message);
        } else if (data.code === "success") {
          drawNotify("success", data.message);
          window.location.href = `/${pathAdmin}/supplier/list`;
        }
      } catch (err) {
        notyf.error("Lỗi kết nối máy chủ!");
      }
    });
}
// End Supplier Edit Form

// Customer Create Form
const customerCreateForm = document.querySelector("#customerCreateForm");
if (customerCreateForm) {
  const validation = new JustValidate('#customerCreateForm');

  validation
    .addField('#fullName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập họ và tên khách hàng!'
      }
    ])
    .addField('#phone', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập số điện thoại!'
      }
    ])
    .onSuccess(async (event) => {
      const formData = new FormData(event.target);
      const dataFinal = Object.fromEntries(formData.entries());

      try {
        const response = await fetch(`/${pathAdmin}/customer/create`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(dataFinal)
        });
        const data = await response.json();

        if (data.code === "error") {
          notyf.error(data.message);
        } else if (data.code === "success") {
          drawNotify("success", data.message);
          location.reload();
        }
      } catch (err) {
        notyf.error("Lỗi kết nối máy chủ!");
      }
    });
}
// End Customer Create Form

// Customer Edit Form
const customerEditForm = document.querySelector("#customerEditForm");
if (customerEditForm) {
  const validation = new JustValidate('#customerEditForm');
  const id = customerEditForm.getAttribute("data-id");

  validation
    .addField('#fullName', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập họ và tên khách hàng!'
      }
    ])
    .addField('#phone', [
      {
        rule: 'required',
        errorMessage: 'Vui lòng nhập số điện thoại!'
      }
    ])
    .onSuccess(async (event) => {
      const formData = new FormData(event.target);
      const dataFinal = Object.fromEntries(formData.entries());

      try {
        const response = await fetch(`/${pathAdmin}/customer/edit/${id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(dataFinal)
        });
        const data = await response.json();

        if (data.code === "error") {
          notyf.error(data.message);
        } else if (data.code === "success") {
          drawNotify("success", data.message);
          window.location.href = `/${pathAdmin}/customer/list`;
        }
      } catch (err) {
        notyf.error("Lỗi kết nối máy chủ!");
      }
    });
}
// End Customer Edit Form